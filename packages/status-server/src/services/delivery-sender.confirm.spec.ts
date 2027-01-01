import { StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import {
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

/** The mails that ask a new subscriber to confirm go through the one queue (F50, tasks 1786 and 1790). */

let signUps: SubscriberWorld;
let world: DeliveryWorld;

beforeEach(async () => {
  signUps = await SubscriberWorld.open();
  world = new DeliveryWorld(signUps.access);
});

afterEach(async () => {
  await signUps.close();
});

/** Queues news of an incident for 200 people, which has waited for longer than everything else. */
async function queueNews(): Promise<void> {
  await world.run(
    `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt)
      VALUES ('outage', 'page', 'incident', 'investigating', 'Payments fail', 'major', 'person', 0, 0, 0)`,
    `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < 200)
      INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
      SELECT 'p' || value, 'page', 'email', 'p' || value || '@example.com', value, 'active', 1, value, 0, '{}' FROM number`,
  );
  await world.addUpdate('first');
  await world.release();
  await world.run("UPDATE delivery SET dueAt = 0 WHERE noticeId = 'first'");
}

describe('DeliverySenderService and new subscribers (F50, task 1790)', () => {
  it('sends each person their own link once', async () => {
    await signUps.signUp(readerAddress);
    await signUps.signUp('other@example.com');
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(true);
    await sender.run();
    await sender.run();

    expect(await sender.hasWork()).toBe(false);
    const { mails } = world.provider;
    expect(mails).toHaveLength(2);
    for (const { address, linkToken } of await signUps.listSubscribers()) {
      const { subject, text = '' } = mails.find(({ to }) => to === address) ?? {};
      expect(subject).toBe('Confirm your status updates about Acme');
      expect(text).toContain(`${subscriberOrigin}/confirm/${linkToken}\n`);
      expect(text).toContain('If it was not you, ignore this mail.');
    }
  });

  it('asks again whoever has left before, and nobody who has confirmed', async () => {
    await signUps.signUp(readerAddress);
    const { addressHash, linkToken } = await signUps.readSubscriber();
    await signUps.write(
      `INSERT INTO suppression (addressHash, at, reason) VALUES ('${addressHash}', 0, 'left')`,
    );
    world.provider.answerWith({ verdict: StatusMailVerdict.tryLater, reason: null });
    await world.buildSender().run();
    expect(world.provider.mails).toHaveLength(1);

    // They found the link in an earlier mail, while this one still waits.
    await signUps.confirm(linkToken);
    world.passLease();
    world.provider.answerWith(accepted);
    await world.buildSender().run();
    expect(world.provider.mails).toHaveLength(1);
    expect((await world.readQueue()).map(({ state }) => state)).toEqual(['dropped']);
  });

  it('sends what one person waits for before what goes to everybody', async () => {
    await signUps.signUp(readerAddress);
    await queueNews();
    await world.buildSender().run();

    expect(world.provider.mails[0]?.to).toBe(readerAddress);
    expect(world.provider.mails).toHaveLength(201);
  });

  it('sends the news before the links to confirm on a day with many of them', async () => {
    const firstPeople = 25;
    const signUpAll = async (from: number, count: number): Promise<void> => {
      for (let index = from; index < from + count; index += 1) {
        const address = `10.0.0.${String(index)}`;
        await signUps.signUp(`new${String(index)}@example.com`, [], { address });
      }
    };
    await signUpAll(0, firstPeople);
    await world.buildSender().run();
    expect(world.provider.mails).toHaveLength(firstPeople);

    await signUpAll(firstPeople, 1);
    await queueNews();
    await world.buildSender().run();
    const { mails } = world.provider;
    expect(mails).toHaveLength(firstPeople + 201);
    expect(mails.at(-1)?.to).toBe('new25@example.com');
  });
});
