import { PublishTargetFault } from '@stainlex/status/test-support/in-memory-publish-target';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeGuardedFetch } from '../test-support/fake-guarded-fetch.spec-support.js';
import {
  FakeHttpRequester,
  type IWorkingServer,
  TickWorld,
  until,
} from '../test-support/tick-world.spec-support.js';

let world: TickWorld;

beforeEach(async () => {
  world = await TickWorld.open();
});

afterEach(() => world.access.close());

/** @returns a way to ask a server's admin for `/healthz`. */
async function openHealth({
  server,
  target,
  serverModule,
}: IWorkingServer): Promise<() => Promise<number>> {
  const handler = await serverModule.createAdminHandler({
    store: server.store,
    publishTarget: target,
    httpRequester: new FakeHttpRequester(),
    guardedFetch: new FakeGuardedFetch(),
    adminUrl: 'https://admin.example.com',
    publicUrl: null,
    generator: '0.0.0-test',
    trustedProxies: 0,
    catchUpGate: new SettableGate(),
    reportFailure: () => undefined,
  });
  return async () =>
    (await handler.handle(new Request('http://admin.invalid/healthz'), '192.0.2.1')).status;
}

describe('AdminHealthService (F50, task 1748)', () => {
  it('is unhealthy when no tick finished for three minutes', async () => {
    const working = await world.buildServer();
    const askHealth = await openHealth(working);
    expect(await askHealth()).toBe(503);

    working.loop.start();
    await until(async () => (await askHealth()) === 200);
    await working.loop.stop();
    world.access.clock.advance(3 * 60_000 - 1);
    expect(await askHealth()).toBe(200);
    world.access.clock.advance(1);
    expect(await askHealth()).toBe(503);
  });

  it('is healthy while the public store is down, because a new start would not help', async () => {
    const working = await world.buildServer();
    working.target.fault = PublishTargetFault.refuseAll;
    const askHealth = await openHealth(working);
    working.loop.start();
    await until(() => world.logLines.length > 0);
    await until(async () => (await askHealth()) === 200);
    await working.loop.stop();
  });
});
