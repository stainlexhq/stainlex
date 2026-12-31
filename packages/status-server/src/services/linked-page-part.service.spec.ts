import { LeaseName, LinkedPageState, StatusConfigPart } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { htmlAnswer } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { deadPage, wellPage } from '../test-support/fake-guarded-fetch.spec-support.js';
import { LinkedPageWorld } from '../test-support/linked-page-world.spec-support.js';

const minuteMs = 60_000;

let world: LinkedPageWorld;

beforeEach(async () => {
  world = await LinkedPageWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await world.screens.close();
});

/** Kills or heals the pages with these numbers. */
function setPages(from: number, to: number, isDead: boolean): void {
  for (let place = from; place < to; place += 1) {
    const host = `vendor${String(place)}.example.com`;
    world.guardedFetch.rules.set(host, isDead ? deadPage : wellPage);
  }
}

/** @returns how many pages have a good read of the last minute. */
async function countFresh(sinceMs: number): Promise<number> {
  const reads = await world.screens.content.linkedPages.listReads('page');
  return reads.filter(({ readAt }) => (readAt ?? 0) >= sinceMs).length;
}

describe('LinkedPagePartService (F50, task 1854)', () => {
  it('reads a hundred pages in one tick, ten at once', async () => {
    await world.addPages(100);
    world.guardedFetch.latencyMs = 500;
    const startMs = world.nowMs;
    await world.tick();

    expect(world.guardedFetch.mostAtOnce).toBe(10);
    expect(await countFresh(startMs)).toBe(100);
    expect(await world.show('Vendor 99')).toMatchObject({ state: LinkedPageState.operational });
    expect(world.logLines).toEqual([]);
  });

  it('gives those that answered the first turn when thirty are dead', async () => {
    await world.addPages(100);
    await world.tickMinutes(1);
    setPages(0, 30, true);
    // In two minutes each of them has had its eight seconds, and all of them are known to be dead.
    await world.tickMinutes(2);

    for (let minute = 0; minute < 3; minute += 1) {
      world.guardedFetch.requests.splice(0);
      const startMs = world.nowMs;
      await world.tickMinutes(1);
      expect(await countFresh(startMs)).toBe(70);
      const places = world.guardedFetch.hosts.map((host) => Number.parseInt(host.slice(6), 10));
      expect(Math.min(...places.slice(0, 70))).toBeGreaterThanOrEqual(30);
    }

    // The dead ones take turns too, so one that is back is found.
    setPages(0, 30, false);
    const startMs = world.nowMs;
    await world.tickMinutes(1);
    expect(await countFresh(startMs)).toBe(100);
  });

  it('gives every page a turn when all of them are slow', async () => {
    await world.addPages(100);
    await world.tickMinutes(1);
    world.guardedFetch.latencyMs = 3_000;
    const startMs = world.nowMs;
    await world.tickMinutes(2);
    expect(await countFresh(startMs)).toBe(100);
  });

  it('ends after twenty seconds and holds up no other part', async () => {
    await world.addPages(100);
    setPages(0, 100, true);
    const startMs = world.nowMs;
    const ranAfterMs = new Map<LeaseName, number>();
    const createPart = (leaseName: LeaseName, runsAfter?: LeaseName): ITickPart => ({
      ...{ leaseName, configPart: StatusConfigPart.publishing },
      ...(runsAfter === undefined ? {} : { runsAfter }),
      run: (): Promise<void> => {
        ranAfterMs.set(leaseName, world.nowMs - startMs);
        return Promise.resolve();
      },
      noteFailure: () => Promise.resolve(),
    });
    await world.tick([
      createPart(LeaseName.feed),
      createPart(LeaseName.publish, LeaseName.linkedPages),
    ]);

    expect(ranAfterMs.get(LeaseName.feed)).toBeLessThan(1_000);
    const publishedAfterMs = ranAfterMs.get(LeaseName.publish) ?? 0;
    expect(publishedAfterMs).toBeGreaterThanOrEqual(20_000);
    expect(publishedAfterMs).toBeLessThan(22_000);
    expect(world.logLines).toEqual([]);
  });

  it('keeps what the others said when one page breaks the reader', async () => {
    await world.addPages(3);
    world.guardedFetch.rules.set('vendor1.example.com', () => {
      throw new Error('sentinel');
    });
    await world.tick();

    expect(await world.show('Vendor 2')).toMatchObject({ state: LinkedPageState.operational });
    expect(world.logLines.join('\n')).toContain('the part linkedPages failed');
    expect(world.logLines.join('\n')).not.toContain('sentinel');
  });

  it('does not ask a page again before the time it named', async () => {
    await world.addPages(1);
    const refusal = { status: 429, retryAfter: '150' };
    world.guardedFetch.rules.set('vendor0.example.com', () => refusal);
    await world.tickMinutes(1);
    expect(await world.findRead('Vendor 0')).toMatchObject({
      ...{ state: null, readAt: null, problem: linkedPageWords.comeBackLater },
    });
    world.guardedFetch.requests.splice(0);
    await world.tickMinutes(2);
    expect(world.guardedFetch.requests).toEqual([]);
    await world.tickMinutes(1);
    expect(world.guardedFetch.requests).not.toEqual([]);
  });

  it('is unknown after five minutes when nobody reads any more', async () => {
    await world.addPages(1);
    await world.tickMinutes(1);
    world.wait(3 * minuteMs);
    expect((await world.show('Vendor 0')).state).toBe(LinkedPageState.operational);
    world.wait(minuteMs);
    expect(await world.show('Vendor 0')).toMatchObject({
      ...{ state: LinkedPageState.unknown, stateBefore: LinkedPageState.operational },
    });
  });

  it('knows no state from HTML, an answer that is too large or too slow, or one of the wrong shape', async () => {
    const answers = [
      ...[{ text: htmlAnswer }, GuardedFetchProblem.answerTooLarge, GuardedFetchProblem.timedOut],
      ...[{ text: '[1, 2]' }, { text: '{"status":{"indicator":"none"},"incidents":"none"}' }],
    ];
    await world.addPages(answers.length + 1);
    for (const [place, answer] of answers.entries()) {
      world.guardedFetch.rules.set(`vendor${String(place)}.example.com`, () => answer);
    }
    await world.tickMinutes(1);

    const names = Array.from(
      { length: answers.length + 1 },
      (_, place) => `Vendor ${String(place)}`,
    );
    const shown = await Promise.all(names.map((name) => world.show(name)));
    expect(shown.map(({ state }) => state)).toEqual([
      ...answers.map(() => LinkedPageState.unknown),
      LinkedPageState.operational,
    ]);
  });

  it('dates a state from when it was first read, and anew after it was unknown', async () => {
    await world.addPages(1);
    const startMs = world.nowMs;
    await world.tickMinutes(2);
    const first = await world.findRead('Vendor 0');
    expect(first?.stateSince).toBeLessThan(startMs + minuteMs);

    setPages(0, 1, true);
    await world.tickMinutes(1);
    expect(await world.findRead('Vendor 0')).toMatchObject({
      ...{ state: LinkedPageState.operational, readAt: first?.readAt },
      problem: linkedPageWords.fetchProblems.timedOut,
    });
    await world.tickMinutes(5);
    setPages(0, 1, false);
    const backMs = world.nowMs;
    await world.tickMinutes(1);
    expect((await world.findRead('Vendor 0'))?.stateSince).toBeGreaterThanOrEqual(backMs);
  });

  it('forgets a good read from later than now when the page is silent', async () => {
    await world.addPages(1);
    await world.tickMinutes(1);
    await world.screens.access.server.store.outsideWrites.write([
      { sql: 'UPDATE linkedPageRead SET readAt = ?1', values: [world.nowMs + 60 * minuteMs] },
    ]);
    setPages(0, 1, true);
    await world.tickMinutes(1);
    expect((await world.findRead('Vendor 0'))?.readAt).toBeNull();
    expect((await world.show('Vendor 0')).state).toBe(LinkedPageState.unknown);
  });

  it('forgets what it read when the address was changed or the line removed meanwhile', async () => {
    await world.addPages(2);
    const { linkedPages } = world.screens.content;
    const [changed, removed] = await world.listPages();
    world.guardedFetch.latencyMs = 1_000;
    const run = world.createPart().run();
    await vi.waitUntil(() => world.guardedFetch.requests.length === 2);
    const asOwner = (): ReturnType<typeof world.screens.asMember> =>
      world.screens.asMember('owner');
    await linkedPages.change(asOwner(), changed?.id ?? '', { url: 'other.example.com' });
    await linkedPages.remove(asOwner(), removed?.id ?? '');
    await world.finish(run);

    expect(await linkedPages.listReads('page')).toEqual([]);
  });

  it('asks nobody for a link without a state, and writes nothing for an empty list', async () => {
    const write = vi.spyOn(world.screens.access.server.store.outsideWrites, 'write');
    await world.finish(world.createPart().run());
    await world.screens.content.linkedPages.add(world.screens.asMember('owner'), [
      { name: 'Only a link', url: 'link.example.com', isRead: false },
    ]);
    await world.finish(world.createPart().run());
    expect(world.guardedFetch.requests).toEqual([]);
    expect(write).not.toHaveBeenCalled();
  });
});

describe('LinkedPageTroubleService (F50, task 1854)', () => {
  it('tells the team once of a page silent for thirty minutes', async () => {
    await world.addPages(3);
    await world.tickMinutes(1);
    setPages(0, 2, true);
    await world.tickMinutes(29);
    expect(world.takeMessages()).toEqual([]);

    await world.tickMinutes(5);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Vendor 0');
    expect(messages[0]).toContain('Vendor 1');
    expect(messages[0]).not.toContain('Vendor 2');
    expect(messages[0]).toContain(linkedPageWords.fetchProblems.timedOut);
    expect(world.logLines).toHaveLength(1);
    expect(world.logLines[0]).toMatch(/^Status\/LinkedPageUnreadable: /);

    setPages(0, 2, false);
    await world.tickMinutes(1);
    setPages(0, 1, true);
    await world.tickMinutes(32);
    expect(world.takeMessages()).toHaveLength(1);
  });

  it('tells it again until somebody hears it, and only logs it where there is no channel', async () => {
    await world.addPages(1);
    setPages(0, 1, true);
    world.wait(31 * minuteMs);
    world.httpRequester.status = 500;
    await world.tickMinutes(3);
    const logged = world.logLines.filter((line) => line.startsWith('Status/LinkedPageUnreadable'));
    expect(logged).toHaveLength(1);
    expect((await world.findRead('Vendor 0'))?.isTold).toBe(0);
    world.httpRequester.status = 200;
    await world.tickMinutes(1);
    expect((await world.findRead('Vendor 0'))?.isTold).toBe(1);

    await world.screens.content.linkedPages.add(world.screens.asMember('owner'), [
      { name: 'Later', url: 'vendor0.example.net' },
    ]);
    world.guardedFetch.rules.set('vendor0.example.net', deadPage);
    world.wait(31 * minuteMs);
    world.logLines.splice(0);
    await world.tick([], false);
    await world.tick([], false);
    expect(world.logLines).toHaveLength(1);
  });
});
