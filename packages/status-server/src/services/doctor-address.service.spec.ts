import { MonitorFailureKind } from '@stainlex/monitor';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  answerWith,
  doctorPublicUrl,
  DoctorWorld,
  type SiteAnswer,
} from '../test-support/doctor-world.spec-support.js';

const pageHost = new URL(doctorPublicUrl).hostname;

let world: DoctorWorld;

beforeEach(async () => {
  world = await DoctorWorld.open();
});

/** @returns the answer of a server that does not know a path. */
function answerMissing(headers: Record<string, string> = {}): SiteAnswer {
  return answerWith(404, '', { date: world.clock.now().toUTCString(), ...headers });
}

/** Lets the page's address answer otherwise at some paths. */
function change(answers: Readonly<Record<string, SiteAnswer>>): void {
  world.rule = ({ hostname, pathname }): SiteAnswer | null =>
    hostname === pageHost ? (answers[pathname] ?? null) : null;
}

/** Lets the page's address serve a file without one of its headers. */
function dropHeader(path: string, name: string): void {
  world.rule = ({ hostname, pathname }, { headers }): SiteAnswer | null =>
    hostname === pageHost && pathname === path
      ? { headers: Object.fromEntries(Object.entries(headers).filter(([key]) => key !== name)) }
      : null;
}

describe('DoctorAddressService (F50, task 1774)', () => {
  it('finds nothing wrong with a page that is set up well, and leaves nothing behind', async () => {
    const keys = [...world.pageTarget.files.keys()];

    expect(await world.findAll()).toEqual([]);
    expect([...world.pageTarget.files.keys()]).toEqual(keys);
    expect([...world.backupTarget.files.keys()]).toEqual([]);
  });

  it('says which of index, type, cache and cross-origin header is missing', async () => {
    const parts = [
      ['the index', (): void => change({ '/': answerMissing() }), 'and / does not', 'index page'],
      [
        'the type',
        (): void => dropHeader('/history', 'content-type'),
        'wrong Content-Type: /history.',
        'text/html',
      ],
      [
        'the cache',
        (): void => dropHeader('/live.json', 'cache-control'),
        'missing (/live.json)',
        'max-age=30',
      ],
      [
        'the cross-origin header',
        (): void => dropHeader('/live.json', 'access-control-allow-origin'),
        'Access-Control-Allow-Origin is missing (/live.json)',
        'CORS',
      ],
    ] as const;
    for (const [name, breakIt, problem, nextStep] of parts) {
      breakIt();
      const found = await world.findAll();
      expect(found, name).toMatchObject([
        { code: 'Status/PublicAddressWrong', severity: 'warning' },
      ]);
      expect(found[0]?.problem, name).toContain(problem);
      expect(found[0]?.nextStep, name).toContain(nextStep);
    }

    // All four at once are four next steps.
    const headers = { date: world.clock.now().toUTCString() };
    world.rule = ({ hostname, pathname }): SiteAnswer | null => {
      if (hostname !== pageHost) return null;
      return pathname === '/' ? answerMissing() : { headers };
    };
    expect(await world.findAll()).toHaveLength(4);
  });

  it.each([
    [{ server: 'cloudflare' }, 'rewrite rule in Cloudflare'],
    [{ 'x-amz-cf-id': 'x' }, 'default root object'],
  ])('knows by %j who must open the front page', async (headers, words) => {
    change({ '/': answerMissing({ ...headers }) });

    expect((await world.findAll())[0]?.nextStep).toContain(words);
  });

  it('asks about Always Online when Cloudflare answers', async () => {
    world.rule = (_url, { headers }): SiteAnswer => ({
      headers: { ...headers, server: 'cloudflare' },
    });
    const report = await world.run();

    expect(report.isFailing).toBe(false);
    expect(report.checks.flatMap(({ findings }) => findings)).toMatchObject([
      { code: 'Status/AlwaysOnline', severity: 'note' },
    ]);
  });

  it.each([
    [
      { failure: { kind: MonitorFailureKind.network, reason: 'fetch failed: ENOTFOUND' } },
      'ENOTFOUND',
      'DNS',
    ],
    [answerWith(403), 'HTTP 403', 'make the bucket public'],
    [answerWith(200, 'Welcome to nginx'), 'something else', 'publishTo'],
  ])('names the one thing to do when the address answers %#', async (answer, problem, nextStep) => {
    world.rule = ({ hostname }): SiteAnswer | null => (hostname === pageHost ? answer : null);
    // A folder, so that nothing is said about the clock.
    world.config = { ...world.config, publishTo: './page' };
    const found = await world.findAll();

    expect(found).toHaveLength(1);
    expect(found[0]?.problem).toContain(problem);
    expect(found[0]?.nextStep).toContain(nextStep);
  });

  it('finds an old copy of a CDN, but not one that its cache time allows', async () => {
    const files = new Map(world.pageTarget.files);
    const readOld = (key: string): SiteAnswer => ({
      body: files.get(key)?.bytes ?? new Uint8Array(),
    });
    change({ '/': readOld('index.html'), '/live.json': readOld('live.json') });
    world.clock.advance(60_000);
    await world.publish(8);
    await world.writeFeed();
    expect(await world.findAll()).toEqual([]);

    world.clock.advance(10 * 60_000);
    await world.writeFeed();
    const found = await world.findAll();
    expect(found).toMatchObject([{ code: 'Status/PublicAddressWrong' }]);
    expect(found[0]?.problem).toContain('about 10 minutes behind');

    // The news alone tells it, too: the front page changes seldom.
    change({ '/live.json': readOld('live.json') });
    await world.publish(8);
    expect((await world.findAll())[0]?.problem).toContain('about 11 minutes behind');
  });

  it('finds an address that has a page for everything', async () => {
    world.rule = ({ hostname }, { status }): SiteAnswer | null =>
      hostname === pageHost && status === 404 ? answerWith(200, 'home') : null;
    const found = await world.findAll();

    expect(found).toHaveLength(1);
    expect(found[0]?.problem).toContain('HTTP 200 and not with 404');
  });

  it('tries the address with a file of its own before there is a page', async () => {
    world.pageTarget.files.clear();
    const [first, ...others] = await world.findAll();
    expect(first?.nextStep).toContain('press Publish');
    expect(first?.severity).toBe('note');
    expect(others).toEqual([]);
    expect([...world.pageTarget.files.keys()]).toEqual([]);

    const date = { date: world.clock.now().toUTCString() };
    world.rule = ({ hostname }): SiteAnswer | null =>
      hostname === pageHost ? answerWith(403, '', date) : null;
    expect((await world.findAll())[0]?.problem).toContain('HTTP 403');
    expect([...world.pageTarget.files.keys()]).toEqual([]);
  });
});
