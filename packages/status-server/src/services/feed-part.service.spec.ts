import {
  CheckProblem,
  ComponentStatus,
  createStatusModule,
  type IIncidentListEntry,
  IncidentState,
  SignalState,
} from '@stainlex/status';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from '@stainlex/status/test-support/in-memory-publish-target';
import {
  FeedRecorder,
  recordedFeeds,
  recordingStartMs,
} from '@stainlex/status/test-support/recorded-feeds';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { feedLimits } from '../constants/feed-limits.constant.js';
import { feedWords } from '../constants/feed-words.constant.js';
import { feedHeartbeatUrl, FeedWorld } from '../test-support/feed-world.spec-support.js';
import { FeedReaderService } from './feed-reader.service.js';

const minuteMs = 60_000;
const feedKey = 'history/feed/default.json';

/** @returns the instant of a minute of the recordings. */
const at = (minute: number): number => recordingStartMs + minute * minuteMs;

let world: FeedWorld;

beforeEach(async () => {
  world = await FeedWorld.open();
});

afterEach(async () => {
  vi.useRealTimers();
  await world.close();
});

/** @returns the messages about the monitor itself, without those about a draft. */
function takeTroubles(): string[] {
  return world.takeMessages().filter((text) => text.includes('reading the monitor'));
}

/** What readers see of `Payments API`, and every incident there is. */
interface IReaderView {
  /** The incidents, drafts included. */
  readonly incidents: readonly IIncidentListEntry[];
  /** The component's colour. */
  readonly shownStatus: ComponentStatus;
  /** The uptime of 90 days. It is rounded down, so 100% means that no outage was counted. */
  readonly uptime: string | undefined;
  /** The sentence that says what the bars of the days show. */
  readonly bars: string | undefined;
}

/** Publishes the page, and reads what it says of `Payments API`; and every incident there is, drafts included. */
async function readWhatReadersSee(): Promise<IReaderView> {
  const { access, content } = world.screens;
  const { publishTarget: target, parts, server } = access;
  const settings = { pageId: 'page', publicUrl: 'https://status.example.com/', generator: 'test' };
  await createStatusModule(parts)
    .createPublishPass({ store: server.store, target, isEmergencyFile: null, settings })
    .publish();
  const page = (await target.read('index.html'))?.text ?? '';
  const [, bars, uptime] =
    /aria-label="(Payments API[^"]*)">.*?<span class="figure">([^<]*)</s.exec(page) ?? [];
  const states = Object.values(IncidentState);
  const incidents = await content.incidents.list('page', { states, limit: 50 });
  const { shownStatus } = await world.screens.find('Payments API');
  return { incidents, shownStatus, uptime, bars };
}

describe('FeedPartService (F50, task 1763)', () => {
  it('knows a failure two minutes after the first one, and changes nothing that readers see', async () => {
    await world.play(recordedFeeds.outage, 9, 12);

    expect(await world.readSignal()).toEqual({ state: SignalState.failing, failingSince: at(10) });
    // The team hears of the draft (task 1764), and of no trouble with the monitor.
    expect(world.takeMessages()).toEqual([expect.stringContaining('A draft waits') as string]);
    expect(world.logLines).toEqual([]);
    expect((await world.screens.find('Payments API')).shownStatus).toBe(
      ComponentStatus.operational,
    );
  });

  it('treats an old feed as quiet, never as down', async () => {
    await world.play(recordedFeeds.quietAndBack, 7, 9);
    await world.play([], 10, 13);
    expect((await world.readSignal())?.state).toBe(SignalState.passing);
    expect(world.takeMessages()).toEqual([]);

    await world.play([], 14, 16);

    expect((await world.readSignal())?.state).toBe(SignalState.unknown);
    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Look at this: reading the monitor');
    expect(messages[0]).toContain('the monitor at default, in acme-monitor/history');
    expect(messages[0]).toContain('nothing since 2026-12-29 10:09 UTC');
    expect(world.logLines).toHaveLength(1);
    expect(world.logLines[0]).toMatch(/^Status\/FeedQuiet: /);

    await world.play(recordedFeeds.quietAndBack, 50, 51);
    expect((await world.readSignal())?.state).toBe(SignalState.passing);
    expect(world.takeMessages()).toEqual([
      expect.stringContaining('Over: reading the monitor') as string,
    ]);
  });

  it.each([
    ['a monitor that has stopped', null],
    ['a check that cannot run', 'k'],
  ] as const)(
    'opens nothing, turns nothing red and takes nothing off the uptime for %s, and when it is back',
    async (_name, silentLetter) => {
      // Publishing without asking: whatever were opened would be on the page.
      const { id } = await world.screens.find('Payments API');
      const changes = { isAutomatic: true, startDate: '2026-09-01' };
      await world.screens.content.components.change(world.screens.asMember('owner'), id, changes);
      const recorder = new FeedRecorder();
      const runAt = async (minute: number, letter: 'p' | 'f' | 'k' | null): Promise<void> => {
        if (letter !== null) await world.put(recorder.run(at(minute), { payments: letter }));
        await world.tickAt(minute);
      };
      const calm = {
        ...{ incidents: [], shownStatus: ComponentStatus.operational, uptime: '100%' },
        bars: 'Payments API: no trouble in the last 90 days.',
      };

      // The last run before the silence failed, which alone confirms nothing.
      for (const [minute, letter] of (['p', 'p', 'p', 'f'] as const).entries()) {
        await runAt(minute, letter);
      }
      expect(await readWhatReadersSee()).toEqual(calm);

      // Two days: minute by minute at first, then every six hours.
      const silentMinutes = [4, 5, 6, 7, 8, 9, 10, 11, 12, 360, 720, 1080, 1440, 1800, 2160, 2520];
      for (const minute of silentMinutes) await runAt(minute, silentLetter);
      expect(await readWhatReadersSee()).toEqual(calm);
      expect((await world.readSignal())?.state).toBe(SignalState.unknown);

      for (let minute = 2880; minute < 2892; minute += 1) await runAt(minute, 'p');
      expect(await readWhatReadersSee()).toEqual(calm);
      expect((await world.readSignal())?.state).toBe(SignalState.passing);
    },
  );

  it('wakes nobody while a check rests at night, and tells the team when the morning brings no run', async () => {
    const recorder = new FeedRecorder({
      schedules: new Map([['payments', { everyMs: null, cron: '*/5 9-16 * * *' }]]),
    });
    await world.put(recorder.run(at(415), { payments: 'p' }));
    for (const minute of [415, 440, 700, 1100, 1380, 1389]) await world.tickAt(minute);
    expect((await world.readSignal())?.state).toBe(SignalState.passing);
    expect(world.takeMessages()).toEqual([]);

    await world.tickAt(1390);
    expect(world.takeMessages()).toEqual([
      expect.stringContaining('nothing since 2026-12-29 16:55 UTC') as string,
    ]);
  });

  it('goes on with the heartbeat while the monitor is silent', async () => {
    await world.tickAt(0);
    expect(world.httpRequester.count(feedHeartbeatUrl)).toBe(1);
  });

  it('treats a skipped check as unknown and tells the team', async () => {
    const recorder = new FeedRecorder();
    await world.watch(
      ['payments', 'refunds'].map((checkName) => ({ checkName, fixedStatus: null })),
    );
    for (const [minute, letter] of [...'ppkkkp'].entries()) {
      const skipped = letter as 'p' | 'k';
      await world.put(recorder.run(at(minute), { payments: skipped, refunds: skipped }));
      await world.tickAt(minute);
      if (minute === 2) expect((await world.readSignal())?.state).toBe(SignalState.unknown);
    }

    // One message for both, and one when it is over.
    const [stopped, over, ...others] = world.takeMessages();
    expect(others).toEqual([]);
    expect(stopped).toContain(
      `the check payments: ${feedWords.checkProblems[CheckProblem.skipped]}`,
    );
    expect(stopped).toContain('the check refunds: ');
    expect(over).toContain('the check payments: It did not work from');
    expect(world.logLines).toHaveLength(2);
    expect(world.logLines[0]).toMatch(/^Status\/CheckUnknown: the check payments\. /);
    expect((await world.readSignal())?.state).toBe(SignalState.passing);
  });

  it('tells of a silent location although a check is known not to run', async () => {
    const recorder = new FeedRecorder({ location: 'london' });
    await world.put(recorder.run(at(0), { payments: 'k' }));
    await world.tickAt(0);
    expect(world.takeMessages()).toHaveLength(1);

    await world.tickAt(10);

    const messages = world.takeMessages();
    expect(messages).toHaveLength(1);
    // Nobody knows whether the check runs again, so that is not over.
    expect(messages[0]).toContain('the monitor at london');
  });

  it('says when a component names a check that the monitor does not have', async () => {
    await world.put(new FeedRecorder().run(at(0), { another: 'p' }));
    await world.tickAt(0);
    expect(world.takeMessages()[0]).toContain(feedWords.checkProblems[CheckProblem.missing]);
  });

  it('keeps the last good feed when a read fails, over a restart too', async () => {
    await world.play(recordedFeeds.outage, 11, 12);
    world.store.fault = PublishTargetFault.refuseAll;
    await world.play([], 13, 16);
    expect((await world.readSignal())?.state).toBe(SignalState.failing);
    expect(takeTroubles()).toEqual([]);

    await world.play([], 17, 18);
    expect((await world.readSignal())?.state).toBe(SignalState.unknown);
    expect(takeTroubles()[0]).toContain('The last try to read it failed');

    world.store.fault = null;
    await world.play(recordedFeeds.outage, 19, 19);
    expect((await world.readSignal())?.state).toBe(SignalState.failing);
  });

  it('refuses a newer format by its number, and keeps the feed it has', async () => {
    await world.play(recordedFeeds.outage, 9, 9);
    const newer = new TextEncoder().encode('{"schemaVersion":2}');
    await world.store.write(feedKey, newer, { contentType: 'application/json', cacheControl: '' });
    await world.tickAt(10);
    expect((await world.readSignal())?.state).toBe(SignalState.passing);

    await world.tickAt(20);
    expect(world.takeMessages()[0]).toContain('schema version 2');
  });

  it('only ever reads the store', async () => {
    world.store.fault = PublishTargetFault.refuseChanges;
    await world.play(recordedFeeds.outage, 9, 10);
    expect(new Set(world.store.calls.map(({ operation }) => operation))).toEqual(
      new Set(['list', 'read']),
    );
    expect(new Set(world.store.calls.map(({ key }) => key))).toEqual(
      new Set(['history/feed/', feedKey]),
    );
  });

  it('says that there is no feed, and that a history in D1 has none', async () => {
    await world.tickAt(0);
    const [message] = world.takeMessages();
    expect(message).toContain('the feed in acme-monitor/history');
    expect(message).toContain('Cloudflare D1');
    // Not that the monitor lacks the check: there is no monitor to lack it.
    expect(message).not.toContain('the check');
  });

  it('forgets a location whose feed was deleted, and a store that is not read any more', async () => {
    const [good] = new FeedRecorder({ location: 'paris' }).runEach(at(0), 'p');
    if (good === undefined) throw new Error('no feed');
    await world.put(good);
    await world.play(recordedFeeds.outage, 0, 0);
    await world.play(recordedFeeds.outage, 10, 10);
    expect(takeTroubles()[0]).toContain('the monitor at paris');

    world.store.files.delete('history/feed/paris.json');
    await world.play(recordedFeeds.outage, 11, 11);
    expect(takeTroubles()[0]).toContain('the monitor at paris');
    await world.play(recordedFeeds.outage, 12, 12);
    expect((await world.readSignal())?.state).toBe(SignalState.failing);

    world.stores.clear();
    await world.tickAt(13);
    expect((await world.readSignal())?.state).toBe(SignalState.unknown);
    expect(takeTroubles()).toEqual([]);
  });

  it('keeps two stores apart that both have a location with one name', async () => {
    const second = new InMemoryPublishTarget();
    world.stores.set('./other', second);
    await world.watch(['payments', 'web'].map((checkName) => ({ checkName, fixedStatus: null })));
    const other = new FeedRecorder();
    for (const [minute, letter] of [...'pfff'].entries()) {
      await world.put(other.run(at(minute), { web: letter as 'p' | 'f' }), second);
      await world.play(recordedFeeds.outage, minute, minute);
    }
    expect((await world.readSignal())?.state).toBe(SignalState.failing);
    expect(takeTroubles()).toEqual([]);
  });

  it('writes nothing about a component while nothing changes', async () => {
    await world.play(recordedFeeds.outage, 0, 1);
    const { store } = world.screens.access.server;
    const write = vi.spyOn(store.outsideWrites, 'write');
    await world.play(recordedFeeds.outage, 2, 3);
    const written = write.mock.calls.flatMap(([statements]) => statements.map(({ sql }) => sql));
    expect(written.filter((sql) => sql.includes('INTO signal'))).toEqual([]);
  });
});

describe('FeedReaderService (F50, task 1763)', () => {
  it('leaves a feed alone that is too large', async () => {
    const files = new InMemoryPublishTarget();
    const body = new Uint8Array(feedLimits.maxFeedBytes + 1);
    await files.write(feedKey, body, { contentType: 'application/json', cacheControl: '' });

    const [read] = await new FeedReaderService([{ address: './monitor', files }]).readStores();

    expect(read?.feeds).toEqual([
      { location: 'default', feed: null, problem: 'it is larger than 1 MB' },
    ]);
    expect(files.calls.map(({ operation }) => operation)).not.toContain('read');
  });

  it('does not wait for ever for a store that hangs, and reads the others', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const hanging = new InMemoryPublishTarget();
    hanging.beforeCall = (): Promise<void> => new Promise(() => undefined);
    const reading = new FeedReaderService([
      { address: './hanging', files: hanging },
      { address: './working', files: new InMemoryPublishTarget() },
    ]).readStores();
    await vi.advanceTimersByTimeAsync(feedLimits.callTimeoutMs);

    expect(await reading).toEqual([
      { store: './hanging', feeds: null, problem: 'The store did not answer in time.' },
      { store: './working', feeds: [], problem: null },
    ]);
  });
});
