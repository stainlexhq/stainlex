import { mailRules } from '@stainlex/status';
import { type IStop, ProcessSwitch } from '@stainlex/status/test-support/process-switch';
import { afterEach, describe, expect, it } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';

/** A sender that is killed while messages are on their way, and another one that comes after it (F50, task 1790). */

const worlds: DeliveryWorld[] = [];

/** Opens a page that is closed after the test. */
async function openWorld(peopleCount: number): Promise<DeliveryWorld> {
  const world = await DeliveryWorld.open(peopleCount);
  worlds.push(world);
  return world;
}

/** Runs a sender that is killed at one of its writes; gives whether it was. */
async function sendAndDie(world: DeliveryWorld, stop: IStop): Promise<boolean> {
  const process = new ProcessSwitch(stop);
  const database = process.wrapDatabase(world.access.server.database);
  await world
    .buildSender(database)
    .run()
    .catch((error: unknown) => {
      if (!process.isStopped) throw error;
    });
  return process.isStopped;
}

/** @returns how many messages went a second time, each with the `Message-ID` of the first. */
function countRepeats({ provider }: DeliveryWorld): number {
  const messageIds = new Set(provider.mails.map(({ messageId }) => messageId));
  expect(messageIds.has(undefined)).toBe(false);
  expect(messageIds.size).toBe(provider.countByAddress().size);
  return provider.mails.length - messageIds.size;
}

afterEach(async () => {
  await Promise.all(worlds.splice(0).map((world) => world.close()));
});

describe('a sender that is killed (F50, task 1790)', () => {
  it('reaches everyone after a kill halfway, at most five of them twice', async () => {
    const peopleCount = 10_000;
    const world = await openWorld(peopleCount);
    await world.addUpdate('large');
    const { database } = world.access.server;
    // The kill is of a process and not of the machine, so nothing here is about the disk.
    await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
    const { provider } = world;
    let isDead = false;
    const assertAlive = (): void => {
      if (isDead) throw new Error('The process was killed.');
    };
    provider.answer = (): typeof accepted => {
      // The provider has the messages that are on their way, and nobody is there any more to hear so.
      if (provider.mails.length >= peopleCount / 2) isDead = true;
      assertAlive();
      return accepted;
    };
    const dying = world.buildSender({
      readAll: (statement) => (assertAlive(), database.readAll(statement)),
      writeBatch: (statements) => (assertAlive(), database.writeBatch(statements)),
      backUp: () => database.backUp(),
    });
    await expect(dying.run()).rejects.toThrow('The process was killed.');
    expect(provider.mails.length).toBeLessThan(peopleCount / 2 + mailRules.connectionCount);

    provider.answerWith(accepted);
    const { database: nextDatabase } = await world.access.openServer();
    await nextDatabase.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
    const next = world.buildSender(nextDatabase);
    await next.run();
    world.passLease();
    await next.run();

    expect(provider.countByAddress().size).toBe(peopleCount);
    const repeatCount = countRepeats(world);
    expect(repeatCount).toBeGreaterThan(0);
    expect(repeatCount).toBeLessThanOrEqual(mailRules.connectionCount);
    expect(await world.read('SELECT countsJson FROM notice')).toEqual([
      { countsJson: `{"sent":${String(peopleCount)}}` },
    ]);
  }, 180_000);

  it('goes on after a stop at every write, with nobody lost and at most five twice', async () => {
    const peopleCount = 7;
    for (const isWritten of [false, true]) {
      let isStopped = true;
      let atWrite = 0;
      while (isStopped) {
        atWrite += 1;
        const world = await openWorld(peopleCount);
        await world.addUpdate('first');
        await world.release();
        await world.addUpdate('second');
        isStopped = await sendAndDie(world, { atWrite, isWritten });
        world.passLease();
        await world.buildSender().run();

        expect(world.provider.countByAddress().size).toBe(peopleCount);
        expect(countRepeats(world)).toBeLessThanOrEqual(isStopped ? mailRules.connectionCount : 0);
        expect(world.provider.mails.every(({ text }) => text.includes('This is second.'))).toBe(
          true,
        );
        expect(await world.read('SELECT countsJson FROM notice ORDER BY rowid')).toEqual([
          { countsJson: '{"replaced":7}' },
          { countsJson: '{"sent":7}' },
        ]);
        await worlds.pop()?.close();
      }
      // The release, the older ones that are replaced, a claim and a note for each person, and the ends.
      expect(atWrite).toBeGreaterThan(2 * peopleCount + 2);
    }
  }, 120_000);

  it('keeps the Message-ID of a repeated message', async () => {
    const world = await openWorld(1);
    await world.addUpdate('first');
    // Its fourth write notes that the message was sent.
    expect(await sendAndDie(world, { atWrite: 4, isWritten: false })).toBe(true);
    await world.buildSender().run();
    expect(world.provider.mails).toHaveLength(1);
    world.passLease();
    await world.buildSender((await world.access.openServer()).database).run();

    const messageId = 'first.p1@status-mail.example.net';
    expect(world.provider.mails).toMatchObject([{ messageId }, { messageId }]);
  });
});
