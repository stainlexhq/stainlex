import type { IStatusDatabase } from '@stainlex/status';
import { afterEach, describe, expect, it } from 'vitest';

import { DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { SenderOrders } from '../test-support/stepped-senders.spec-support.js';

/** Two servers that both believe that the job is theirs (F50, task 1790). */

let world: DeliveryWorld;

/** Opens a page whose queue holds one message for each person, and a connection for each of two senders. */
async function openQueue(peopleCount: number): Promise<IStatusDatabase[]> {
  world = await DeliveryWorld.open(peopleCount);
  await world.addUpdate('first');
  await world.release();
  const connections = [world.access.server.database, (await world.access.openServer()).database];
  // Nothing here is about the disk, and there are many writes.
  for (const connection of connections) {
    await connection.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  }
  return connections;
}

/** @returns whether everybody got a message, and nobody but for so many got a second one. */
function isRight(
  counts: ReadonlyMap<string, number>,
  peopleCount: number,
  repeatCount: number,
): boolean {
  const sentCount = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return counts.size === peopleCount && sentCount <= peopleCount + repeatCount;
}

afterEach(async () => {
  await world.close();
});

describe('two senders on one queue (F50, task 1790)', () => {
  it('sends nothing twice with two senders', async () => {
    const connections = await openQueue(400);
    await Promise.all(connections.map((connection) => world.buildSender(connection).run()));

    expect(world.provider.mails).toHaveLength(400);
    expect(world.provider.countByAddress().size).toBe(400);
  });

  it.each([
    // Two messages with a sleep too have more orders than a test has time for.
    { peopleCount: 2, extraMoves: ['kill'] as const, leastPlaces: 1_000 },
    { peopleCount: 1, extraMoves: ['kill', 'sleep'] as const, leastPlaces: 100 },
    { peopleCount: 2, extraMoves: ['kill', 'recover'] as const, leastPlaces: 1_000 },
    { peopleCount: 1, extraMoves: ['kill', 'sleep', 'recover'] as const, leastPlaces: 100 },
  ])(
    'loses nobody in any order of their steps, and repeats only what a killed one had sent: $extraMoves',
    async ({ peopleCount, extraMoves, leastPlaces }) => {
      const connections = await openQueue(peopleCount);
      const orders = new SenderOrders(world, connections, extraMoves);
      await orders.tryAll(({ attempts, counts, isPaused, lostAnswerCount, moves }) => {
        // A refusal of everything costs nobody an attempt, and is over once a message was taken.
        const isQueueRight = !isPaused && attempts.every((count) => count === 1);
        if (isQueueRight && isRight(counts, peopleCount, lostAnswerCount)) return;
        expect([moves, counts, lostAnswerCount, attempts, isPaused]).toEqual([]);
      });
      expect(orders.placeCount).toBeGreaterThan(leastPlaces);
    },
    300_000,
  );
});
