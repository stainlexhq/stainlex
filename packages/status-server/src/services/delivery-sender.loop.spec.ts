import {
  ChangeActorKind,
  createStatusModule,
  IncidentState,
  StatusMailVerdict,
} from '@stainlex/status';
import { fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accepted, FakeProvider } from '../test-support/delivery-world.spec-support.js';
import { TickWorld, until } from '../test-support/tick-world.spec-support.js';
import type { TickLoopService } from './tick-loop.service.js';

/** The queue of emails in servers that run (F50, task 1790). */

const slackWebhook = 'https://hooks.example.com/services/sentinel-webhook';

let world: TickWorld;
let provider: FakeProvider;
const loops: TickLoopService[] = [];

/** Lets the timers of the loops run for some time. The time of the database moves with them. */
async function passTime(durationMs: number): Promise<void> {
  world.access.clock.advance(durationMs);
  await vi.advanceTimersByTimeAsync(durationMs);
}

/** Says something new about the open incident, as a person in the admin does. */
async function addUpdate(): Promise<void> {
  const content = createStatusModule(world.access.parts).createContentServices(
    world.access.server.store,
  );
  const actor = { kind: ChangeActorKind.member, id: null };
  const change = { id: 'more is known', pageId: fullDatabasePageId, actor };
  await content.incidents.update({ change, seenRevision: null }, 'outage000001', {
    state: IncidentState.identified,
    message: 'We know more.',
  });
}

/** Runs one statement in the database. */
async function run(sql: string): Promise<void> {
  await world.access.server.database.writeBatch([{ sql, values: [] }]);
}

beforeEach(async () => {
  world = await TickWorld.open();
  provider = new FakeProvider();
  world.subscriberMail = {
    ...{ mailer: provider, perSecond: 10, subscriberUrl: 'https://status-mail.example.net' },
    ...{ from: 'status@example.com', smtpUrl: 'smtps://smtp.example.com' },
  };
  await run('DELETE FROM notice');
  await run(
    "UPDATE mailTest SET passedSender = 'status@example.com smtp.example.com', passedAt = 1",
  );
  await run(
    "UPDATE subscriber SET isWholePage = 1, channel = 'email', address = 'ada@example.com'",
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(async () => {
  await Promise.all(loops.splice(0).map((loop) => loop.stop()));
  vi.useRealTimers();
  await world.access.close();
});

describe('the emails of a running server (F50, task 1790)', () => {
  it('asks the people of an imported list by itself (task 1806)', async () => {
    const { loop, server, serverModule } = await world.buildServer();
    const { imports } = serverModule.createSubscriberTools(server.store);
    await imports.import(
      { kind: ChangeActorKind.host, id: null },
      {
        ...{ bytes: new TextEncoder().encode('email\neve@example.com'), ownerWords: null },
        isDryRun: false,
      },
    );
    loops.push(loop);
    loop.start();
    await until(async () => {
      await passTime(1_000);
      return provider.mails.length > 0;
    });
    expect(provider.mails).toMatchObject([{ to: 'eve@example.com' }]);
    expect(provider.mails[0]?.subject).toMatch(/^Confirm/);
    expect(world.logLines).toEqual([]);
  });

  it('tells of an update by itself, once the page has it, with two servers too', async () => {
    const servers = [await world.buildServer(), await world.buildServer()];
    servers.forEach(({ loop }) => {
      loops.push(loop);
      loop.start();
    });
    await until(() => world.isPublished());
    expect(provider.mails).toEqual([]);

    await addUpdate();
    for (let second = 0; second < 10; second += 1) {
      await passTime(1_000);
      await until(() => world.isPublished());
    }
    await until(() => provider.mails.length > 0);
    expect(provider.mails).toHaveLength(1);
    expect(provider.mails[0]).toMatchObject({ to: 'ada@example.com' });
    expect(provider.mails[0]?.text).toContain('We know more.');
    expect(world.logLines).toEqual([]);
  });

  it('starts by itself when the provider is back', async () => {
    const { loop } = await world.buildServer({ teamAlerts: { slackWebhook } });
    provider.answerWith({ verdict: StatusMailVerdict.pause, reason: '535 5.7.8 wrong password' });
    loops.push(loop);
    loop.start();
    await until(() => world.isPublished());
    await addUpdate();
    while (provider.mails.length === 0) {
      await passTime(1_000);
      await until(() => world.isPublished());
    }
    await until(() => world.httpRequester.count(slackWebhook) === 1);
    expect(world.logLines).toEqual([expect.stringContaining('Status/MailPaused')]);

    provider.answerWith(accepted);
    for (let second = 0; second < 50; second += 1) await passTime(1_000);
    expect(provider.mails).toHaveLength(1);
    for (let second = 0; second < 15; second += 1) {
      await passTime(1_000);
      await until(() => world.isPublished());
    }
    await until(() => world.httpRequester.count(slackWebhook) === 2);
    expect(provider.mails).toHaveLength(2);
  });

  it('tells the team when the queue cannot be read', async () => {
    const { loop } = await world.buildServer({ teamAlerts: { slackWebhook } });
    await run('ALTER TABLE notice RENAME TO elsewhere');
    loops.push(loop);
    loop.start();
    await until(() => world.logLines.some((line) => line.includes('the part email failed')));
    expect(world.httpRequester.count(slackWebhook)).toBeGreaterThan(0);
  });
});
