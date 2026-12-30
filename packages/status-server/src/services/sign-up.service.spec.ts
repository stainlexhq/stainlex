import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readerAddress, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';

let world: SubscriberWorld;

/** @returns how many rows a table has. */
async function count(table: string): Promise<number> {
  const [row] = await world.read<{ rows: number }>(`SELECT count(*) AS rows FROM ${table}`);
  return row?.rows ?? 0;
}

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('SignUpService (F50, task 1786)', () => {
  it('keeps one row and one waiting mail, however often and in whatever case the address is typed', async () => {
    await world.signUp(readerAddress, ['webhooks0001']);
    const first = await world.readSubscriber();
    world.access.clock.advance(60_000);
    for (const typed of ['Reader@Example.com', ' READER@example.COM ', readerAddress]) {
      await world.signUp(typed, ['paymentsapi1']);
    }

    const subscriber = await world.readSubscriber();
    expect(subscriber).toMatchObject({
      ...{ id: first.id, linkToken: first.linkToken, state: 'unconfirmed', isWholePage: 0 },
      ...{ address: readerAddress, addressHash: await world.hash(readerAddress) },
      createdAt: first.createdAt + 60_000,
    });
    expect(subscriber.linkToken).toMatch(/^[\w-]{43}$/);
    expect(await world.read('SELECT componentId FROM subscriberComponent')).toEqual([
      { componentId: 'paymentsapi1' },
    ]);
    expect(await count('notice')).toBe(1);
    expect(await count('delivery')).toBe(1);
  });

  it('changes nothing for somebody who has confirmed', async () => {
    await world.signUp(readerAddress);
    await world.confirm((await world.readSubscriber()).linkToken);
    await world.write("UPDATE delivery SET state = 'sent'");
    const before = await world.readSubscriber();
    world.access.clock.advance(60_000);
    await world.signUp(readerAddress, ['webhooks0001']);

    expect(await world.readSubscriber()).toEqual(before);
    expect(await count('subscriberComponent')).toBe(0);
    expect(await world.read('SELECT kind FROM notice ORDER BY createdAt')).toEqual([
      { kind: 'confirm' },
      { kind: 'manage' },
    ]);
  });

  it('keeps the choice of a refused address when a stranger types it, and still sends the mail', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001']);
    await world.write("UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5");
    await world.write("UPDATE delivery SET state = 'sent'");
    const before = await world.readSubscriber();
    world.access.clock.advance(3_600_000);
    await world.signUp(readerAddress);

    expect(await world.readSubscriber()).toEqual(before);
    expect(await world.read('SELECT componentId FROM subscriberComponent')).toEqual([
      { componentId: 'webhooks0001' },
    ]);
    expect(await world.read("SELECT state FROM delivery WHERE state = 'waiting'")).toHaveLength(1);
    await world.confirm(token);
    expect(await world.readSubscriber()).toMatchObject({ state: 'active', isWholePage: 0 });
  });

  it('moves no revision and writes nothing in the change log', async () => {
    await world.signUp(readerAddress);
    await world.confirm((await world.readSubscriber()).linkToken);

    expect(await world.read('SELECT revision FROM page')).toEqual([{ revision: 1 }]);
    expect(await count('change')).toBe(0);
  });
});
