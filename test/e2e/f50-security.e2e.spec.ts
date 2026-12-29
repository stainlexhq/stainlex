import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { EmergencyAction } from '../../packages/status/src/enums/emergency-action.enum.js';
import { createStatusModule } from '../../packages/status/src/status.module.js';
import { fullDatabasePageId } from '../../packages/status/src/test-support/full-database.spec-support.js';
import { emergencyValidators } from '../../packages/status/src/test-support/emergency-page.spec-support.js';
import {
  innerAddress,
  makeRowsHostile,
  toHostileText,
} from '../../packages/status/src/test-support/hostile-rows.spec-support.js';
import { PublishTargetFault } from '../../packages/status/src/test-support/in-memory-publish-target.spec-support.js';
import {
  findPrivateStrings,
  privateTextMark,
} from '../../packages/status/src/test-support/private-strings.spec-support.js';
import { createSender } from '../../packages/status-server/src/test-support/admin-access.spec-support.js';
import { FullAdmin } from '../../packages/status-server/src/test-support/full-admin.spec-support.js';
import {
  TickWorld,
  until,
} from '../../packages/status-server/src/test-support/tick-world.spec-support.js';
import { isCi } from './docs-site-e2e-support.ts';
import {
  findHostileMarkup,
  type IPageReport,
  isHtml,
  SecurityStage,
  watchPages,
} from './f50-security-stage.ts';
import { findBrowser, HeadlessBrowser } from './headless-browser.ts';

/**
 * F50, task 1775: what a reviewer of the status page wants to see, over a database with a row in every table. The pages, the
 * files, the routes and the forms are listed by the product itself, so a new one is in here without a word. The routes and
 * who may open them are in `packages/status-server/src/services/route-walk.spec.ts`.
 */

const browserPath = findBrowser();

const options = { skip: browserPath === null && !isCi, timeout: 300_000 };

/** A text that leaves an address, a key and a login in the log, if anything lets it. */
const secretText = `${privateTextMark}Error of someone@example.com at https://user:sentinel@store.example.com/?key=sentinel`;

describe('the pages of a hostile database in a browser (F50, task 1775)', options, () => {
  let browser: HeadlessBrowser;
  let profilePath: string;
  let stage: SecurityStage;
  let publicPages: IPageReport[];
  let screens: IPageReport[];

  beforeAll(async () => {
    if (browserPath === null) {
      throw new Error('no Chrome or Edge on this machine');
    }
    profilePath = mkdtempSync(join(tmpdir(), 'stainlex-status-security-'));
    browser = await HeadlessBrowser.open(browserPath, profilePath);
    stage = await SecurityStage.open();
    await watchPages(browser);
    publicPages = [];
    for (const address of stage.listPublicPages()) {
      publicPages.push(await stage.visit(browser, address));
    }
    const addresses = await stage.listScreens();
    await stage.signIn(browser);
    screens = [];
    for (const address of addresses) {
      screens.push(await stage.visit(browser, address));
    }
  }, 300_000);

  afterAll(async () => {
    await browser.close();
    rmSync(profilePath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await stage.close();
  });

  it('shows hostile text as text on the page, in the admin and in feeds', async () => {
    const pages = [...publicPages, ...screens];
    expect(pages.map(({ path, ran, markup }) => ({ path, ran, markup }))).toEqual(
      pages.map(({ path }) => ({ path, ran: null, markup: [] })),
    );
    // The texts did get as far as the reader, letter by letter.
    const publicText = publicPages.map(({ text }) => text).join('\n');
    const adminText = screens.map(({ text }) => text).join('\n');
    for (const name of ['component.name', 'componentGroup.name', 'incident.name', 'page.name']) {
      expect(publicText).toContain(toHostileText(name));
      expect(adminText).toContain(toHostileText(name));
    }
    for (const name of ['component.description', 'incident.postmortemText']) {
      expect(publicText).toContain(`<script>window.ran='${name}'</script>`);
    }
    for (const name of ['incidentUpdate.body', 'member.name', 'member.email', 'apiToken.name']) {
      expect(adminText).toContain(`<script>window.ran='${name}'</script>`);
    }

    // Those of `emergency/` that wait for a person, on the change log.
    expect(adminText).toContain(toHostileText('emergency.name'));
    expect(adminText).toContain(toHostileText('emergency.reason'));

    const feeds = [...stage.full.access.publishTarget.files].filter(([, { contentType }]) =>
      /rss|atom/.test(contentType),
    );
    expect(feeds.map(([key]) => key).toSorted()).toEqual(['history.atom', 'history.rss']);
    for (const [key, { bytes }] of feeds) {
      const text = JSON.stringify(new TextDecoder().decode(bytes));
      const feed = await browser.evaluate<{ isBroken: boolean; text: string; markup: string[] }>(
        `(() => {
          const feed = new DOMParser().parseFromString(${text}, 'application/xml');
          const parts = [...feed.querySelectorAll('item > description, entry > content')].map(({ textContent }) => textContent);
          const drawn = parts.map((part) => new DOMParser().parseFromString(part, 'text/html'));
          return {
            isBroken: feed.querySelector('parsererror') !== null,
            text: feed.documentElement.textContent,
            markup: [...${findHostileMarkup}(feed), ...drawn.flatMap(${findHostileMarkup})],
          };
        })()`,
      );
      expect(feed.isBroken, key).toBe(false);
      expect(feed.text).toContain(toHostileText('incident.name'));
      // What a reader draws as HTML. Titles and the description of the feed itself are plain text (RSS 2.0, RFC 4287).
      expect(feed.markup, key).toEqual([]);
    }
  });

  it('serves no script the policy does not allow', async () => {
    for (const { origin, path, refused, scripts, loaded } of [...publicPages, ...screens]) {
      expect(refused, path).toEqual([]);
      expect(
        [...scripts, ...loaded].filter((address) => !address.startsWith(`${origin}/`)),
      ).toEqual([]);
      for (const address of new Set(scripts)) {
        const { ok, headers } = await fetch(address);
        expect(ok, address).toBe(true);
        expect(headers.get('Content-Type')).toMatch(/^text\/javascript/);
      }
    }
    expect(
      new Set([...publicPages, ...screens].flatMap(({ scripts }) => scripts)).size,
    ).toBeGreaterThan(1);
    // The policy is at work, on both hosts: the same text in the page itself does not run.
    for (const address of [`${stage.publicUrl}/`, `${stage.admin.address}/people`]) {
      await stage.visit(browser, address);
      await browser.evaluate(
        "document.body.append(Object.assign(document.createElement('script'), { textContent: 'window.ran = 1' })); document.body.insertAdjacentHTML('beforeend', '<img src=x onerror=\"window.ran = 2\">'); new Promise((resolve) => setTimeout(resolve, 200))",
      );
      expect(await browser.evaluate('window.ran ?? null'), address).toBeNull();
      expect(await browser.evaluate('refused.join()'), address).toContain('script-src');
    }
  });

  it('gives hostile text back as text from every form of the admin', async () => {
    const send = createSender(stage.admin.handler);
    // What an owner does to the people comes last, because it can end this owner's own way in.
    const forms = screens
      .flatMap((screen) => screen.forms)
      .filter(({ action }) => action !== '/sign-out')
      .toSorted(
        (left, right) => Number(left.action === '/people') - Number(right.action === '/people'),
      );
    const echoes: string[] = [];
    for (const { action, fields, textNames } of forms) {
      await stage.full.clearLimits();
      const cookie = await stage.full.access.signIn('owner');
      const { formToken } = await stage.full.access.readMember(cookie);
      const form = new URLSearchParams();
      for (const [name, value] of fields) {
        form.append(name, textNames.includes(name) ? toHostileText(`form.${name}`) : value);
      }
      form.set('formToken', formToken);
      const headers = { Origin: stage.admin.address };
      const response = await send({ method: 'POST', path: action, cookie, form, headers });
      const html = await response.text();
      expect(response.status, `${action} ${html.slice(0, 200)}`).not.toBe(500);
      if (!isHtml(response)) continue;
      const markup = await browser.evaluate(
        `${findHostileMarkup}(new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html'))`,
      );
      expect(markup, action).toEqual([]);
      if (html.includes('window.ran=&#39;form.')) echoes.push(action);
    }

    expect(new Set(echoes).size).toBeGreaterThan(3);
  });

  it('shows the text of a file that a stranger planted in emergency/ as text', async () => {
    const { access } = stage.full;
    const hostile = toHostileText('emergency');
    // A title has a limit, and a file over it is not shown at all.
    const title = `"><script>window.ran='title'</script><img src=x onerror="window.ran='title'">`;
    const file = {
      ...{ schemaVersion: 1, id: 'planted00001', at: access.clock.now().toISOString() },
      ...{ generator: hostile, pageId: fullDatabasePageId, incidentId: 'planted00002' },
      action: EmergencyAction.openIncident,
      fields: { name: title, state: 'investigating', message: hostile },
    };
    const options = { contentType: 'application/json', cacheControl: 'no-store' };
    const bytes = new TextEncoder().encode(JSON.stringify(file));
    await access.publishTarget.write(`emergency/${file.id}.json`, bytes, options);
    // The clock of this store stands still, and a file dated a day after the store got it does not count.
    const stored = access.publishTarget.files.get(`emergency/${file.id}.json`);
    if (stored !== undefined) stored.modifiedAt = access.clock.now();
    await createStatusModule(access.parts)
      .createEmergencyPublisher({
        ...{ target: access.publishTarget, validators: emergencyValidators },
        settings: { generator: '1', commandArguments: [], publishArguments: [] },
      })
      .publish();

    for (const path of ['/', '/incidents/planted00002', '/history']) {
      const { markup, ran, refused, text } = await stage.visit(
        browser,
        `${stage.publicUrl}${path}`,
      );
      expect({ path, markup, ran, refused }).toEqual({ path, markup: [], ran: null, refused: [] });
      expect(text).toContain(title);
    }
  });

  it('shows the people and the keys of a restored page as text', async () => {
    const { access } = stage.full;
    const marks = access.buildServerModule().createRestoreMarkService(access.server.store);
    await marks.markRestored(fullDatabasePageId);
    // Those of the full database are switched off and ended, and Home shows only what works.
    await access.server.database.writeBatch(
      [
        'UPDATE member SET disabledAt = NULL',
        "UPDATE apiToken SET revokedAt = NULL, createdBy = 'owner'",
      ].map((sql) => ({ sql, values: [] })),
    );
    await stage.signIn(browser);

    const { markup, ran, refused, text } = await stage.visit(browser, `${stage.admin.address}/`);
    expect({ markup, ran, refused }).toEqual({ markup: [], ran: null, refused: [] });
    expect(text).toContain('restored from a backup');
    expect(text).toContain(toHostileText('member.name'));
    expect(text).toContain(toHostileText('apiToken.name'));
  });
});

/** What the server of a test may call. */
const calledAddresses = {
  heartbeatUrl: 'https://heartbeat.example.com/sentinel',
  teamAlerts: { slackWebhook: 'https://hooks.example.com/sentinel' },
};

/** The part of a `package.json` that is read here. */
interface IPackageFile {
  /** The packages it brings, with their versions. */
  dependencies: Record<string, string>;
}

describe('what leaves the server (F50, task 1775)', { timeout: 120_000 }, () => {
  it('finds no private string in any published file or log line', async () => {
    const world = await TickWorld.open();
    const full = await FullAdmin.open();
    try {
      const { loop, target } = await world.buildServer();
      loop.start();
      await until(() => world.isPublished());
      await loop.stop();
      expect(target.files.size).toBeGreaterThan(20);
      for (const [key, { bytes, contentType }] of target.files) {
        const text = new TextDecoder().decode(bytes);
        expect([key, findPrivateStrings(`${key} ${contentType} ${text}`)]).toEqual([key, []]);
      }

      const logLines = await collectLogLines(world, full);
      expect(logLines.length).toBeGreaterThan(20);
      for (const line of logLines) {
        expect(findPrivateStrings(line), line).toEqual([]);
        expect(line).not.toMatch(/sentinel|@/);
      }
    } finally {
      await world.access.close();
      await full.access.close();
    }
  });

  it('calls no address because a text names it', async () => {
    const callFetch = vi.spyOn(globalThis, 'fetch');
    const world = await TickWorld.open();
    const full = await FullAdmin.open(makeRowsHostile);
    try {
      await makeRowsHostile(world.access.server.database);
      const { loop } = await world.buildServer(calledAddresses);
      loop.start();
      await until(() => world.httpRequester.count(calledAddresses.heartbeatUrl) > 0);
      await loop.stop();
      await full.openEveryScreen(await full.buildHandler());

      const addresses = world.httpRequester.requests.map(({ url }) => url);
      expect(new Set(addresses)).toEqual(new Set([calledAddresses.heartbeatUrl]));
      expect(callFetch).not.toHaveBeenCalled();
      // The page did say it, so the server had every chance.
      expect(world.readFrontPage()).toContain(innerAddress);
    } finally {
      callFetch.mockRestore();
      await world.access.close();
      await full.access.close();
    }
  });

  it('takes one exact version of each package it brings, at least seven days old', () => {
    const readText = (path: string): string =>
      readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
    // `ajv` has the range of the whole repository; the lockfile and the shrinkwrap of the release fix it.
    for (const name of ['status', 'status-server', 'status-runners']) {
      const { dependencies } = JSON.parse(
        readText(`packages/${name}/package.json`),
      ) as IPackageFile;
      const loose = Object.entries(dependencies).filter(
        ([dependency, version]) =>
          dependency !== 'ajv' && version !== 'workspace:*' && !/^\d+\.\d+\.\d+$/.test(version),
      );
      expect(loose, name).toEqual([]);
    }
    const minutes = /^minimumReleaseAge: (\d+)$/m.exec(readText('pnpm-workspace.yaml'))?.[1];
    expect(Number(minutes)).toBeGreaterThanOrEqual(7 * 24 * 60);
  });
});

/** Makes everything fail that can: each route, the store, the database, Slack, the heartbeat and the monitor's store. */
async function collectLogLines(world: TickWorld, full: FullAdmin): Promise<string[]> {
  const lines: string[] = [];
  const reportFailure = (line: string): void => void lines.push(line);
  const handler = await full.buildHandler({ reportFailure });
  await full.openEveryScreen(handler);
  for (const route of handler.routes) {
    route.handle = (): Promise<Response> => Promise.reject(new Error(secretText));
  }
  await full.openEveryScreen(handler);
  await full.access.server.database.writeBatch([{ sql: 'DROP TABLE session', values: [] }]);
  await createSender(handler)({ path: '/people', cookie: '__Host-session=x' });

  const failing = { fault: PublishTargetFault.refuseAll };
  const feedStore = {
    address: 's3://user:sentinel@monitor/history',
    files: Object.assign(world.access.publishTarget, failing),
  };
  const { loop, target } = await world.buildServer(calledAddresses, [feedStore], feedStore.files);
  Object.assign(target, failing);
  world.httpRequester.status = 500;
  await world.renameComponent('Another name');
  loop.start();
  await until(() => world.logLines.some((line) => line.includes('the part backup failed')));
  await loop.stop();
  return [...lines, ...world.logLines];
}
