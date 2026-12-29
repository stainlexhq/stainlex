import { PublishTargetFault } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TickWorld, until } from '../test-support/tick-world.spec-support.js';
import type { TickLoopService } from './tick-loop.service.js';

const heartbeatUrl = 'https://heartbeat.example.com/ping/sentinel-heartbeat';
const slackWebhook = 'https://hooks.example.com/services/sentinel-webhook';

let world: TickWorld;
const loops: TickLoopService[] = [];

/** Starts a loop, which the spec stops after the test. */
function start(loop: TickLoopService): void {
  loops.push(loop);
  loop.start();
}

/** Lets the timers of the loops run for some time. The time of the database moves with them. */
async function passTime(durationMs: number): Promise<void> {
  world.access.clock.advance(durationMs);
  await vi.advanceTimersByTimeAsync(durationMs);
}

beforeEach(async () => {
  world = await TickWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  await Promise.all(loops.splice(0).map((loop) => loop.stop()));
  vi.useRealTimers();
  await world.access.close();
});

describe('TickLoopService (F50, task 1748)', () => {
  it('publishes within a second of a change', async () => {
    const { loop } = await world.buildServer();
    start(loop);
    await until(() => world.isPublished());

    await world.renameComponent('Event delivery');
    await passTime(1_000);
    // The timers stand still from here on, so only what began within the second can publish it.
    await until(() => world.isPublished());

    expect(world.readFrontPage()).toContain('Event delivery');
    expect(world.logLines).toEqual([]);
  });

  it('runs a job once with two copies of the server', async () => {
    const servers = [await world.buildServer(), await world.buildServer()];
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (openGate = resolve));
    servers.forEach(({ loop, target }) => {
      target.beforeCall = (): Promise<void> => gate;
      start(loop);
    });
    const countPublishers = (): number =>
      servers.filter(({ target }) => target.calls.length > 0).length;
    await until(() => countPublishers() > 0);
    // Both look for a change again and again while one of them publishes it.
    await passTime(2_000);
    openGate();
    await until(() => world.isPublished());
    await passTime(2_000);

    expect(countPublishers()).toBe(1);
  });

  it('tries a failed pass again with the next tick and not before, and says since when it fails', async () => {
    const { loop, target } = await world.buildServer({
      heartbeatUrl,
      teamAlerts: { slackWebhook },
    });
    target.fault = PublishTargetFault.refuseAll;
    const startedAtMs = world.access.clock.now().getTime();
    start(loop);
    await until(() => world.httpRequester.count(slackWebhook) === 1);
    await passTime(1_000);
    const callCount = target.calls.length;
    await passTime(30_000);

    expect(target.calls).toHaveLength(callCount);
    const failure = await world.readFailure();
    expect(failure?.failingSince).toBe(startedAtMs);
    expect(failure?.lastError).toContain('The store refused to');

    await passTime(30_000);
    await until(() => target.calls.length > callCount);
    expect((await world.readFailure())?.failingSince).toBe(startedAtMs);
    expect(world.httpRequester.count(heartbeatUrl)).toBe(0);

    target.fault = null;
    await passTime(60_000);
    await until(() => world.httpRequester.count(heartbeatUrl) === 1);

    expect(await world.isPublished()).toBe(true);
    expect(await world.readFailure()).toEqual({ failingSince: null, lastError: null });
    expect(world.httpRequester.count(slackWebhook)).toBe(2);
    expect(world.logLines.join('\n')).toContain('Status/PublishFailed');
  });

  it('tells the team when the heartbeat is not taken, and never its address', async () => {
    const { loop } = await world.buildServer({ heartbeatUrl, teamAlerts: { slackWebhook } });
    world.httpRequester.status = 500;
    start(loop);
    await until(() => world.logLines.length > 1);

    expect(world.httpRequester.count(heartbeatUrl)).toBe(2);
    expect(world.httpRequester.count(slackWebhook)).toBe(1);
    expect(world.logLines.join('\n')).toContain('The heartbeat was not delivered');
    expect(world.logLines.join('\n')).not.toContain('sentinel');
  });

  it('lets a pass get to its end before it stops', async () => {
    const { loop, target } = await world.buildServer();
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (openGate = resolve));
    target.beforeCall = ({ operation }): Promise<void> =>
      operation === 'write' ? gate : Promise.resolve();
    start(loop);
    await until(() => target.calls.some(({ operation }) => operation === 'write'));

    let isStopped = false;
    const stopped = loop.stop().then(() => (isStopped = true));
    await passTime(5_000);
    expect(isStopped).toBe(false);
    openGate();
    await stopped;

    expect(await world.isPublished()).toBe(true);
    expect(target.files.has('live.json')).toBe(true);
  });
});
