import { type IStatusDatabase, type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { afterEach, describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { until } from '../test-support/tick-world.spec-support.js';

/** A long queue, one from before a start, and a provider that hangs on one person (F50, task 1790). */

let world: DeliveryWorld;

/** Waits a moment, as a server does between two looks at the queue. */
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

/** Makes the provider hang on the first message to a person; gives what lets it answer. */
function hangOn(address: string): () => void {
  let letGo = (): void => undefined;
  const isFree = new Promise<IStatusMailOutcome>((resolve) => {
    letGo = (): void => resolve(accepted);
  });
  world.provider.answer = ({ to }): Promise<IStatusMailOutcome> | IStatusMailOutcome =>
    to === address ? isFree : accepted;
  return letGo;
}

/** @returns the updates that a person was sent, in order. */
function listSentTo(address: string): string[] {
  return world.provider.mails
    .filter(({ to }) => to === address)
    .map(({ messageId = '' }) => messageId.split('.')[0] ?? '');
}

/** A connection that notes how many deliveries each write sets aside or ends, by the turn of the process. */
function watchEnds(pieces: Map<number, number[]>): IStatusDatabase {
  const { database } = world.access.server;
  let turn = 0;
  return {
    readAll: (statement) => database.readAll(statement),
    writeBatch: async (statements): Promise<number[]> => {
      const counts = await database.writeBatch(statements);
      const isPiece = statements.some(
        ({ sql }) => sql.startsWith('UPDATE delivery') && /newerNoticeId = |reason = /.test(sql),
      );
      const count = counts.reduce((sum, changed) => sum + changed, 0);
      if (isPiece && count > 5) {
        pieces.set(turn, [...(pieces.get(turn) ?? []), count]);
        // Set before the sender's own timer, so it is over before the next piece.
        setTimeout(() => (turn += 1), 0);
      }
      return counts;
    },
    backUp: () => database.backUp(),
  };
}

afterEach(async () => {
  await world.close();
});

describe('a long queue (F50, task 1790)', () => {
  it('ends what is outdated in large pieces, and lets the server do other things in between', async () => {
    world = await DeliveryWorld.open(2_500);
    await world.addWaiting('first', 'second', 'third');
    const byTurn = new Map<number, number[]>();
    await world.buildSender(watchEnds(byTurn)).run();

    const pieces = [...byTurn.values()];
    expect(pieces.every((counts) => counts.length === 1)).toBe(true);
    expect(Math.max(...pieces.flat())).toBeLessThanOrEqual(1_000);
    expect(pieces.length).toBeLessThan(20);
    expect(world.provider.mails).toHaveLength(2_500);
    expect(
      await world.read(
        'SELECT state, COUNT(*) AS count FROM delivery GROUP BY state ORDER BY state',
      ),
    ).toEqual([
      { state: 'replaced', count: 5_000 },
      { state: 'sent', count: 2_500 },
    ]);
  }, 120_000);

  it('looks at a queue of 100,000 in no time', async () => {
    world = await DeliveryWorld.open(25_000);
    await world.addWaiting('first', 'second', 'third', 'fourth');
    const sender = world.buildSender();
    // The first run sets the older ones aside, and is stopped by the first message.
    world.provider.answer = (): IStatusMailOutcome => {
      void sender.stop();
      return accepted;
    };
    await sender.run();
    const next = world.buildSender();
    const times: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      const startedAt = readThreadTimeMs();
      expect(await next.hasWork()).toBe(true);
      times.push(readThreadTimeMs() - startedAt);
    }
    // It takes one or two. The best of five.
    expect(Math.min(...times)).toBeLessThan(20);
  }, 120_000);

  it('holds what waited when the server started until its first pass has compared the page', async () => {
    world = await DeliveryWorld.open(3);
    await world.addWaiting('old');
    world.gate.isOpen = false;
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(false);
    await sender.run();
    expect(world.provider.mails).toEqual([]);

    // What a person asks for goes, and what is new.
    const now = String(world.access.clock.now().getTime());
    await world.run(
      `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
        VALUES ('link', 'page', 'subscriber', 'p1', 'manage', 'link', 1, '{}', ${now}, ${now})`,
      "INSERT INTO delivery (noticeId, subscriberId, state, dueAt) VALUES ('link', 'p1', 'waiting', 0)",
      "DELETE FROM subscriber WHERE id = 'p3'",
    );
    await sender.run();
    expect(listSentTo('p1@example.com')).toEqual(['link']);
    await world.addWaiting('new');
    await world.run("DELETE FROM delivery WHERE noticeId = 'new' AND subscriberId = 'p2'");
    await sender.run();
    expect(listSentTo('p1@example.com')).toEqual(['link', 'new']);
    expect(listSentTo('p2@example.com')).toEqual([]);

    world.gate.isOpen = true;
    expect(await sender.hasWork()).toBe(true);
    world.gate.isOpen = false;
    await sender.run();
    expect(listSentTo('p2@example.com')).toEqual(['old']);
  });

  it('goes on with the others while the provider hangs on one', async () => {
    world = await DeliveryWorld.open(200);
    await world.addWaiting('first');
    const letGo = hangOn('p1@example.com');
    const run = world.buildSender(undefined, { pause }).run();
    await until(() => world.provider.mails.length === 200);

    // They hear of the next one too. The one whose first message is on its way waits, so that the two stay in order.
    await world.addWaiting('second');
    await until(() => world.provider.mails.length === 399);
    await pause();
    expect(listSentTo('p1@example.com')).toEqual(['first']);
    letGo();
    await run;
    expect(listSentTo('p1@example.com')).toEqual(['first', 'second']);
    expect(world.provider.mails).toHaveLength(400);
  }, 60_000);

  it('ends a run in time while the provider hangs, and notes that message before the server stops', async () => {
    world = await DeliveryWorld.open(8);
    await world.addWaiting('first');
    const letGo = hangOn('p1@example.com');
    const sender = world.buildSender(undefined, { pause });
    const run = sender.run();
    await until(() => world.provider.mails.length === 8);
    world.access.clock.advance(deliveryRules.runMs);
    await run;
    await world.addWaiting('second');
    const next = sender.run();
    await until(() => world.provider.mails.length === 15);

    const stopped = sender.stop();
    letGo();
    await Promise.all([stopped, next]);
    expect(await world.readStates()).toContain('first to p1: sent');
  });

  it('sends what a clock a day ahead has put off, and nothing that is put off for good reason', async () => {
    world = await DeliveryWorld.open(2);
    await world.addWaiting('first');
    const now = world.access.clock.now().getTime();
    await world.run(
      `UPDATE delivery SET dueAt = ${String(now + 86_400_000)} WHERE subscriberId = 'p1'`,
      `UPDATE delivery SET dueAt = ${String(now + 3_600_000)} WHERE subscriberId = 'p2'`,
    );
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(true);
    await sender.run();
    expect(world.provider.mails.map(({ to }) => to)).toEqual(['p1@example.com']);
  });

  it('sends nothing about a component that somebody has dropped meanwhile', async () => {
    world = await DeliveryWorld.open(2);
    await world.run(
      `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt) VALUES ('api', 'page', 'API', 0, 0, 0)`,
      'UPDATE subscriber SET isWholePage = 0',
      "INSERT INTO subscriberComponent (subscriberId, componentId) SELECT id, 'api' FROM subscriber",
    );
    await world.addUpdate('first');
    await world.run(`UPDATE notice SET detailJson = '{"revision":0,"componentIds":["api"]}'`);
    await world.release();
    await world.run("DELETE FROM subscriberComponent WHERE subscriberId = 'p1'");
    await world.buildSender().run();

    expect(await world.readStates()).toEqual(['first to p1: dropped', 'first to p2: sent']);
  });

  it('claims nothing once the queue is paused, by whomever, and tells the team at once', async () => {
    world = await DeliveryWorld.open(30);
    await world.addWaiting('first');
    let refuse = (): void => undefined;
    const isRefused = new Promise<IStatusMailOutcome>((resolve) => {
      refuse = (): void => resolve({ verdict: StatusMailVerdict.pause, reason: '535 refused' });
    });
    world.provider.answer = ({ to }): Promise<IStatusMailOutcome> | IStatusMailOutcome =>
      ['p1@example.com', 'p10@example.com'].includes(to) ? isRefused : accepted;
    let turnCount = 0;
    const waitForTurn = async (): Promise<void> => {
      turnCount += 1;
      if (turnCount === 11) world.access.clock.advance(deliveryRules.runMs);
      // The run of the message that hangs is over, and the next one has read the queue.
      if (turnCount !== 12) return;
      refuse();
      await until(() => world.team.alerts.length > 0);
    };
    const sender = world.buildSender(undefined, { pause, rate: { waitForTurn } });
    await sender.run();
    const sentCount = world.provider.mails.length;
    expect(sentCount).toBeLessThan(12);
    await sender.run();

    expect(world.provider.mails.length).toBeLessThanOrEqual(sentCount + 1);
    expect(await sender.hasWork()).toBe(false);
    expect((await world.readStates()).filter((line) => line.endsWith('sending'))).toEqual([]);
  });

  it('counts nobody as lost whose newer update is still to be sent', async () => {
    world = await DeliveryWorld.open(3);
    await world.addWaiting('first');
    world.access.clock.advance(3 * 3_600_000);
    await world.addWaiting('second');
    world.provider.answerWith({ verdict: StatusMailVerdict.pause, reason: '535 refused' });
    await world.buildSender().run();
    // The first is over four hours old now, and the queue is tried again.
    world.access.clock.advance(3_600_000);
    world.provider.answerWith(accepted);
    await world.buildSender().run();

    expect(await world.read('SELECT countsJson FROM notice ORDER BY rowid')).toEqual([
      { countsJson: '{"replaced":3}' },
      { countsJson: '{"sent":3}' },
    ]);
  });
});
