import { ChangeActorKind, createStatusModule } from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DeliveryWorld } from '../test-support/delivery-world.spec-support.js';

const minuteMs = 60_000;

let world: DeliveryWorld;
beforeEach(async () => {
  world = await DeliveryWorld.open(2);
});
afterEach(async () => {
  await world.close();
});

/** Plans downtime two hours ahead of which nobody is told, and lets the hour before come. */
async function remind(): Promise<void> {
  const { access } = world;
  const module = createStatusModule(access.parts);
  const { store } = access.server;
  const startMs = access.clock.now().getTime() + 120 * minuteMs;
  await module.createContentServices(store).downtimes.open(
    {
      seenRevision: null,
      change: { id: 'plan', pageId: 'page', actor: { kind: ChangeActorKind.member, id: 'owner' } },
    },
    {
      ...{
        name: 'Database upgrade',
        message: 'We are doing planned work.',
        isTellingWanted: false,
      },
      ...{ scheduledFor: startMs, scheduledUntil: startMs + 60 * minuteMs },
    },
  );
  access.clock.advance(60 * minuteMs);
  await module.createClockServices(store, new SettableGate()).downtimeReminders.remindDue('page');
  await world.run(
    "INSERT INTO publication (pageId, publisherId, publishedRevision) VALUES ('page', 'test', 9)",
  );
}

describe('the reminder before downtime (F50, task 1796)', () => {
  it('goes to people with its own words and the last thing that was said', async () => {
    await remind();
    await world.buildSender().run();

    const [mail, ...others] = world.provider.mails;
    expect(others).toHaveLength(1);
    expect(mail?.subject).toContain('Reminder');
    expect(mail?.text).toContain('This planned maintenance starts soon.');
    expect(mail?.text).toContain('We are doing planned work.');
  });

  it('goes to nobody when the mail waited until it is more than 15 minutes late', async () => {
    for (const [minutes, count] of [
      [15, 2],
      [16, 0],
    ] as const) {
      await world.close();
      world = await DeliveryWorld.open(2);
      await remind();
      await world.release();
      world.access.clock.advance(minutes * minuteMs);
      await world.buildSender().run();
      expect(world.provider.mails, String(minutes)).toHaveLength(count);
    }
    expect((await world.readStates()).every((line) => line.endsWith(': dropped'))).toBe(true);
  });

  it('goes to nobody once the downtime has begun, was cancelled or was moved', async () => {
    const changes = [
      "UPDATE incident SET state = 'in_progress' WHERE kind = 'maintenance'",
      "UPDATE incident SET state = 'cancelled' WHERE kind = 'maintenance'",
      "UPDATE incident SET scheduledFor = scheduledFor + 1 WHERE kind = 'maintenance'",
    ];
    for (const change of changes) {
      await world.close();
      world = await DeliveryWorld.open(2);
      await remind();
      await world.release();
      await world.run(change);
      await world.buildSender().run();
      expect(world.provider.mails, change).toEqual([]);
      expect((await world.readStates()).every((line) => line.endsWith(': dropped'))).toBe(true);
    }
  });
});
