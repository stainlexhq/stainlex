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

/** Puts a change made without the admin, which did not fit, beside the page, as a pass does when it finds one. */
async function addConflict(): Promise<void> {
  await world.access.server.database.writeBatch([
    {
      sql: `INSERT INTO emergencyEntry (id, state, reason, documentJson, seenAt) VALUES (?1, 'conflict', ?2, '"<html>"', ?3)`,
      values: ['conflict0001', 'it is over.', world.access.clock.now().getTime()],
    },
  ]);
}

/** Lets messages that {@link holdMessages} holds get their answer. */
let releaseMessages: () => void = () => undefined;

/** Holds the answer to every message, as a mail server does that does not answer. */
function holdMessages(): void {
  const { httpRequester } = world;
  const send = httpRequester.send.bind(httpRequester);
  const gate = new Promise<void>((resolve) => (releaseMessages = resolve));
  vi.spyOn(httpRequester, 'send').mockImplementation(async (request) => {
    const answer = send(request);
    await gate;
    return answer;
  });
}

beforeEach(async () => {
  world = await TickWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  releaseMessages();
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

  it('tells the log and the team once that somebody else changed a published file', async () => {
    const { loop, target } = await world.buildServer({ teamAlerts: { slackWebhook } });
    start(loop);
    await until(() => world.isPublished());

    for (let minute = 0; minute < 3; minute += 1) {
      const body = new TextEncoder().encode('Buy cheap things here');
      await target.write('index.html', body, { contentType: 'text/html', cacheControl: '' });
      await passTime(60_000);
      await until(() => !world.readFrontPage().includes('cheap'));
      await until(() => world.isPublished());
    }
    await until(() => world.httpRequester.count(slackWebhook) > 0);

    expect(world.httpRequester.count(slackWebhook)).toBe(1);
    expect(world.logLines).toEqual([
      expect.stringMatching(/^Status\/ForeignFile: .* a new key\. The files: index\.html\.$/),
    ]);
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

  it('tells nobody that publishing failed while a slow store answers one call after the other', async () => {
    const { loop, target } = await world.buildServer({ teamAlerts: { slackWebhook } });
    const writes: Array<() => void> = [];
    let heldCount = 0;
    target.beforeCall = ({ operation }): Promise<void> => {
      if (operation !== 'write' || heldCount === 3) return Promise.resolve();
      heldCount += 1;
      return new Promise((resolve) => writes.push(resolve));
    };
    start(loop);
    // Two and a half minutes in all, longer than a part may stand still.
    for (let answerCount = 0; answerCount < 3; answerCount += 1) {
      await until(() => writes.length > 0);
      await passTime(50_000);
      writes.shift()?.();
    }
    await until(() => world.isPublished());

    expect(world.logLines).toEqual([]);
    expect(world.httpRequester.count(slackWebhook)).toBe(0);
  });

  it('publishes while a message about a change that did not fit is still on its way', async () => {
    await addConflict();
    holdMessages();
    const { loop } = await world.buildServer({ teamAlerts: { slackWebhook } });
    start(loop);
    await until(() => world.httpRequester.count(slackWebhook) === 1);

    await world.renameComponent('Event delivery');
    await passTime(1_000);
    await until(() => world.readFrontPage().includes('Event delivery'));

    releaseMessages();
    await loop.stop();
    expect(world.httpRequester.count(slackWebhook)).toBe(1);
  });

  it('tells of a change that did not fit once, also when the server starts anew before anybody heard', async () => {
    await addConflict();
    world.httpRequester.status = 500;
    const first = await world.buildServer({ teamAlerts: { slackWebhook } });
    start(first.loop);
    await until(() => world.httpRequester.count(slackWebhook) === 1);
    await first.loop.stop();

    world.httpRequester.status = 200;
    await passTime(180_000);
    const second = await world.buildServer({ teamAlerts: { slackWebhook } });
    start(second.loop);
    await until(() => world.httpRequester.count(slackWebhook) === 2);
    await second.loop.stop();
    const third = await world.buildServer({ teamAlerts: { slackWebhook } });
    start(third.loop);
    await until(() => world.isPublished());
    await passTime(180_000);
    await third.loop.stop();

    const texts = world.httpRequester.requests.map(({ body }) =>
      new TextDecoder().decode(body ?? undefined),
    );
    expect(texts.filter((text) => text.includes('it is over.'))).toHaveLength(2);
  });

  it('publishes a change, and with the next tick, while the message that it failed is still on its way', async () => {
    holdMessages();
    const { loop, target } = await world.buildServer({ teamAlerts: { slackWebhook } });
    target.fault = PublishTargetFault.refuseAll;
    start(loop);
    await until(() => world.httpRequester.count(slackWebhook) === 1);

    target.fault = null;
    await passTime(60_000);
    await until(() => world.isPublished());
    await world.renameComponent('Event delivery');
    await passTime(1_000);
    await until(() => world.readFrontPage().includes('Event delivery'));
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
