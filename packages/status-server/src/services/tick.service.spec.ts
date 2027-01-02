import { type IStatusConfig, LeaseName, StatusConfigPart } from '@stainlex/status';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TickPartOutcome } from '../enums/tick-part-outcome.enum.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { AdminAccess } from '../test-support/admin-access.spec-support.js';
import { noRestore, silentReports } from '../test-support/idle-publishing.spec-support.js';
import { FakeHttpRequester, until } from '../test-support/tick-world.spec-support.js';
import { AdminHealthService } from './admin-health.service.js';
import { HeartbeatService } from './heartbeat.service.js';
import { PublishingPartService } from './publishing-part.service.js';
import { TickService } from './tick.service.js';

const heartbeatUrl = 'https://heartbeat.example.com/ping';

let access: AdminAccess;
let httpRequester: FakeHttpRequester;
let logLines: string[];
let ranParts: string[];

/** @returns a part that does as the test says, and remembers its end. */
function createPart(
  leaseName: LeaseName,
  configPart: StatusConfigPart,
  work: () => Promise<void> = () => Promise.resolve(),
): ITickPart {
  return {
    leaseName,
    configPart,
    run: async (): Promise<void> => {
      await work();
      ranParts.push(leaseName);
    },
    noteFailure: () => Promise.resolve(),
  };
}

/** @returns a tick over the parts, on a server of its own. */
async function buildTick(
  parts: readonly ITickPart[],
  config: Pick<IStatusConfig, 'teamAlerts'> = {},
): Promise<TickService> {
  const { store } = await access.openServer();
  const reportFailure = (line: string): void => void logLines.push(line);
  const alerts = access
    .buildServerModule()
    .createTeamAlertService({ store, config, httpRequester, mailer: null, reportFailure });
  return new TickService(parts, {
    leases: store.leases,
    alerts,
    health: new AdminHealthService(access.clock),
    heartbeat: new HeartbeatService(heartbeatUrl, httpRequester, alerts, reportFailure),
    reportFailure,
  });
}

beforeEach(async () => {
  access = await AdminAccess.open([]);
  httpRequester = new FakeHttpRequester();
  logLines = [];
  ranParts = [];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await access.close();
});

const { signal } = new AbortController();

describe('TickService (F50, task 1748)', () => {
  it('goes on with the other parts when one fails', async () => {
    const tick = await buildTick([
      createPart(LeaseName.publish, StatusConfigPart.publishing, () =>
        Promise.reject(new Error('sentinel-secret')),
      ),
      createPart(LeaseName.feed, StatusConfigPart.monitorHistory),
      createPart(LeaseName.mail, StatusConfigPart.email),
    ]);
    await tick.runTick(signal);

    expect(ranParts.sort()).toEqual([LeaseName.feed, LeaseName.mail]);
    expect(logLines).toEqual([
      expect.stringMatching(
        /^internalFault: the part publishing failed\. An internal fault: Error at .*\(?tick\.service\.spec\.ts:\d+\)?\.$/,
      ),
    ]);
    expect(httpRequester.count(heartbeatUrl)).toBe(0);

    await (
      await buildTick([createPart(LeaseName.publish, StatusConfigPart.publishing)])
    ).runTick(signal);
    expect(ranParts).toContain(LeaseName.publish);
    expect(httpRequester.count(heartbeatUrl)).toBe(1);
  });

  it('has nothing to publish, and is well, before there is a page', async () => {
    const { store } = await access.openServer();
    const createPass = vi.fn();
    const publishing = new PublishingPartService(
      store,
      { createPass, catchUp: noRestore },
      access.parts,
      silentReports,
    );
    await (await buildTick([publishing])).runTick(signal);

    expect(createPass).not.toHaveBeenCalled();
    expect(httpRequester.count(heartbeatUrl)).toBe(1);
  });

  it('waits for a run that a change began, and then runs the part itself on what was found meanwhile', async () => {
    const ends: Array<() => void> = [];
    const publishing: ITickPart = {
      ...createPart(LeaseName.publish, StatusConfigPart.publishing, () => {
        return ends.length > 0 ? Promise.resolve() : new Promise((resolve) => ends.push(resolve));
      }),
      runsAfter: LeaseName.linkedPages,
    };
    const tick = await buildTick([
      createPart(LeaseName.linkedPages, StatusConfigPart.email),
      publishing,
    ]);
    const begun = tick.runPart(publishing);
    await until(() => ends.length === 1);
    let isFinished = false;
    const ticked = tick.runTick(signal).then(() => (isFinished = true));
    await until(() => ranParts.includes(LeaseName.linkedPages));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(isFinished).toBe(false);

    ends[0]?.();
    await expect(begun).resolves.toBe(TickPartOutcome.done);
    await ticked;
    expect(ranParts).toEqual([LeaseName.linkedPages, LeaseName.publish, LeaseName.publish]);
  });

  it('lets a part run again while the team is still being told that it failed', async () => {
    let isBroken = true;
    const publishing = createPart(LeaseName.publish, StatusConfigPart.publishing, () =>
      isBroken ? Promise.reject(new Error('broken')) : Promise.resolve(),
    );
    const slackWebhook = 'https://slack.example.com/hook';
    const tick = await buildTick([], { teamAlerts: { slackWebhook } });
    let answer: () => void = () => undefined;
    const send = httpRequester.send.bind(httpRequester);
    const sending = vi.spyOn(httpRequester, 'send').mockImplementation(async (request) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return send(request);
    });
    const failing = tick.runPart(publishing);
    await until(() => sending.mock.calls.length === 1);

    isBroken = false;
    const next = tick.runPart(publishing);
    await until(() => ranParts.includes(LeaseName.publish));
    answer();
    await expect(failing).resolves.toBe(TickPartOutcome.failed);
    // That it is back is told after the next run, since the first message was still on its way.
    await expect(next).resolves.toBe(TickPartOutcome.done);
  });

  it('gives waiting for a run and its own run two minutes together, and calls no slow run a failure', async () => {
    const slowMs = 100_000;
    const publishing: ITickPart = {
      ...createPart(
        LeaseName.publish,
        StatusConfigPart.publishing,
        () => new Promise((resolve) => setTimeout(resolve, slowMs)),
      ),
      runsAfter: LeaseName.linkedPages,
    };
    const tick = await buildTick([
      createPart(LeaseName.linkedPages, StatusConfigPart.email),
      publishing,
    ]);
    const passUntil = async (durationMs: number): Promise<void> => {
      for (let passedMs = 0; passedMs < durationMs; passedMs += 1_000) {
        await vi.advanceTimersByTimeAsync(1_000);
        await nextTurn();
      }
    };
    const begun = tick.runPart(publishing);
    await passUntil(1_000);
    let isFinished = false;
    const ticked = tick.runTick(signal).then(() => (isFinished = true));
    await passUntil(115_000);
    expect(isFinished).toBe(false);
    await passUntil(8_000);
    expect(isFinished).toBe(true);
    await Promise.all([begun, ticked]);

    let isIdle = false;
    const idle = tick.waitUntilIdle().then(() => (isIdle = true));
    await passUntil(10_000);
    expect(isIdle).toBe(false);
    await passUntil(slowMs);
    await idle;
    expect(ranParts.filter((name) => name === String(LeaseName.publish))).toHaveLength(2);
    expect(logLines).toEqual([]);
  });

  it('does not wait for ever for a part that hangs, nor lets another begin beside it at once', async () => {
    const hanging = createPart(
      LeaseName.publish,
      StatusConfigPart.publishing,
      () => new Promise(() => undefined),
    );
    const tick = await buildTick([hanging, createPart(LeaseName.mail, StatusConfigPart.email)]);
    let isFinished = false;
    const ticked = tick.runTick(signal).then(() => (isFinished = true));
    await until(() => ranParts.includes(LeaseName.mail));
    await vi.advanceTimersByTimeAsync(119_000);
    expect(isFinished).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    await ticked;

    expect(logLines[0]).toContain('tickPartTimedOut: the part publishing failed.');
    const next = await buildTick([]);
    const working = createPart(LeaseName.publish, StatusConfigPart.publishing);
    await expect(next.runPart(working)).resolves.toBe(TickPartOutcome.heldElsewhere);
    access.clock.advance(120_000);
    await expect(next.runPart(working)).resolves.toBe(TickPartOutcome.done);
  });

  it('calls a part that goes on for longer than two minutes no failure, and ends the tick meanwhile', async () => {
    let finish: () => void = () => undefined;
    const slow: ITickPart = {
      ...createPart(LeaseName.publish, StatusConfigPart.publishing),
      run: async (noteProgress): Promise<void> => {
        const progress = setInterval(noteProgress, 60_000);
        await new Promise<void>((resolve) => (finish = resolve));
        clearInterval(progress);
        ranParts.push(LeaseName.publish);
      },
    };
    const tick = await buildTick([slow, createPart(LeaseName.mail, StatusConfigPart.email)]);
    let isFinished = false;
    const ticked = tick.runTick(signal).then(() => (isFinished = true));
    await until(() => ranParts.includes(LeaseName.mail));
    for (let minute = 1; minute <= 5; minute += 1) {
      access.clock.advance(60_000);
      await vi.advanceTimersByTimeAsync(60_000);
      await nextTurn();
    }

    // Else the server would count as dead while its first publishing is under way.
    await until(() => isFinished);
    await ticked;
    expect(logLines).toEqual([]);
    expect(httpRequester.count(heartbeatUrl)).toBe(1);
    const other = createPart(LeaseName.publish, StatusConfigPart.publishing);
    await expect((await buildTick([])).runPart(other)).resolves.toBe(TickPartOutcome.heldElsewhere);
    expect(ranParts).not.toContain(LeaseName.publish);

    finish();
    await tick.waitUntilIdle();
    expect(ranParts).toContain(LeaseName.publish);
    expect(logLines).toEqual([]);
  });

  it('fails a part two minutes after the last sign that it goes on', async () => {
    const stuck: ITickPart = {
      ...createPart(LeaseName.publish, StatusConfigPart.publishing),
      run: (noteProgress) => {
        setTimeout(noteProgress, 100_000);
        return new Promise(() => undefined);
      },
    };
    const tick = await buildTick([]);
    let outcome: TickPartOutcome | null = null;
    const running = tick.runPart(stuck).then((ended) => (outcome = ended));
    await until(() => vi.getTimerCount() === 3);
    await vi.advanceTimersByTimeAsync(219_000);
    await nextTurn();
    expect(outcome).toBeNull();
    expect(logLines).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    await running;

    expect(outcome).toBe(TickPartOutcome.failed);
    expect(logLines[0]).toContain('tickPartTimedOut: the part publishing failed.');
  });

  it('keeps the lease of a part that takes longer than a lease lasts', async () => {
    let finish: () => void = () => undefined;
    const long = createPart(
      LeaseName.publish,
      StatusConfigPart.publishing,
      () => new Promise((resolve) => (finish = resolve)),
    );
    const [first, second] = [await buildTick([]), await buildTick([])];
    const running = first.runPart(long);
    for (let step = 0; step < 3; step += 1) {
      access.clock.advance(50_000);
      await vi.advanceTimersByTimeAsync(30_000);
    }

    const other = createPart(LeaseName.publish, StatusConfigPart.publishing);
    await expect(second.runPart(other)).resolves.toBe(TickPartOutcome.heldElsewhere);
    finish();
    await expect(running).resolves.toBe(TickPartOutcome.done);
    await expect(second.runPart(other)).resolves.toBe(TickPartOutcome.done);
  });
});
