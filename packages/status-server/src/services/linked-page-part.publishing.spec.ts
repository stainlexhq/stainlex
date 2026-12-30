import { createStatusModule, LinkedPageState, LinkedPageStateService } from '@stainlex/status';
import { fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deadPage } from '../test-support/fake-guarded-fetch.spec-support.js';
import { type IWorkingServer, TickWorld, until } from '../test-support/tick-world.spec-support.js';

/** The host of the one line in the list of the full database. */
const host = 'status.example.com';

const hourMs = 60 * 60_000;

let world: TickWorld;

beforeEach(async () => {
  world = await TickWorld.open();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await world.access.close();
});

/** Lets the timers of the loops run for some time. The time of the database moves with them. */
async function passTime(durationMs: number): Promise<void> {
  world.access.clock.advance(durationMs);
  await vi.advanceTimersByTimeAsync(durationMs);
}

/** @returns the state that the page would show of the line now. */
async function readState(): Promise<LinkedPageState | null> {
  const { access } = world;
  const content = createStatusModule(access.parts).createContentServices(access.server.store);
  const [read] = await content.linkedPages.listReads(fullDatabasePageId);
  return new LinkedPageStateService(access.clock).resolve(true, read).state;
}

/** Starts a server, waits for its first pass, and stops it. */
async function publishOnce(): Promise<IWorkingServer> {
  const running = await world.buildServer();
  running.loop.start();
  await until(() => world.isPublished());
  await until(() => running.target.files.has('live.json'));
  await until(async () => (await readState()) === LinkedPageState.operational);
  await running.loop.stop();
  return running;
}

describe('LinkedPagePartService and publishing (F50, task 1854)', () => {
  it('publishes no green state after a restart before it has read again', async () => {
    await publishOnce();
    world.access.clock.advance(hourMs);
    expect(await readState()).toBe(LinkedPageState.unknown);
    world.guardedFetch.requests.splice(0);
    world.guardedFetch.latencyMs = 1_000;
    const { loop, target } = await world.buildServer();
    const callsBefore = target.calls.length;
    const statesWhenPublishing: Array<LinkedPageState | null> = [];
    target.beforeCall = async (): Promise<void> => {
      statesWhenPublishing.push(await readState());
    };

    loop.start();
    await until(() => world.guardedFetch.requests.length === 1);
    await passTime(500);
    expect(target.calls).toHaveLength(callsBefore);
    await passTime(1_000);
    await until(() => statesWhenPublishing.length > 0);
    await loop.stop();

    expect(new Set(statesWhenPublishing)).toEqual(new Set([LinkedPageState.operational]));
  });

  it('publishes after a restart although the page is dead, and shows it as unknown', async () => {
    await publishOnce();
    world.access.clock.advance(hourMs);
    world.guardedFetch.requests.splice(0);
    world.guardedFetch.rules.set(host, deadPage);
    const { loop, target } = await world.buildServer();
    const callsBefore = target.calls.length;
    loop.start();
    await until(() => world.guardedFetch.requests.length === 1);
    await passTime(8_000);
    await until(() => target.calls.length > callsBefore);
    await loop.stop();

    expect(await readState()).toBe(LinkedPageState.unknown);
  });

  it('publishes a change of the page at once while other pages are being read', async () => {
    await publishOnce();
    world.guardedFetch.requests.splice(0);
    world.guardedFetch.rules.set(host, deadPage);
    const { loop } = await world.buildServer();
    loop.start();
    await until(() => world.guardedFetch.requests.length === 1);

    await world.renameComponent('Event delivery');
    await passTime(1_000);
    await until(() => world.readFrontPage().includes('Event delivery'));
    await passTime(8_000);
    await loop.stop();
  });

  it('goes on reading and publishing while a message to the team hangs', async () => {
    await publishOnce();
    world.guardedFetch.rules.set(host, deadPage);
    const { store } = world.access.server;
    await store.outsideWrites.write([
      { sql: "UPDATE linkedPageRead SET readAt = 1, problem = 'silent'", values: [] },
    ]);
    world.access.clock.advance(hourMs);
    world.guardedFetch.requests.splice(0);
    const answers: Array<() => void> = [];
    const send = world.httpRequester.send.bind(world.httpRequester);
    vi.spyOn(world.httpRequester, 'send').mockImplementation(async (request) => {
      await new Promise<void>((resolve) => answers.push(resolve));
      return send(request);
    });
    const { loop, target } = await world.buildServer({
      teamAlerts: { slackWebhook: 'https://slack.example.com/hook' },
    });
    const countLiveFiles = (): number =>
      target.calls.filter(({ operation, key }) => operation === 'write' && key === 'live.json')
        .length;
    loop.start();
    await until(() => world.guardedFetch.requests.length === 1);
    await passTime(8_000);
    await until(() => answers.length === 1 && countLiveFiles() === 1);

    await passTime(52_000);
    await until(() => world.guardedFetch.requests.length === 2);
    await passTime(8_000);
    await until(() => countLiveFiles() === 2);
    expect(answers).toHaveLength(1);

    answers[0]?.();
    await loop.stop();
  });

  it('writes nothing public when nothing changed', async () => {
    await publishOnce();
    const { loop, target } = await world.buildServer();
    const callsBefore = target.calls.length;
    world.access.clock.advance(60_000);
    loop.start();
    await until(() =>
      target.calls.slice(callsBefore).some(({ operation }) => operation === 'write'),
    );
    await loop.stop();

    const written = target.calls
      .slice(callsBefore)
      .filter(({ operation }) => operation === 'write');
    expect(new Set(written.map(({ key }) => key))).toEqual(new Set(['live.json']));
  });
});
