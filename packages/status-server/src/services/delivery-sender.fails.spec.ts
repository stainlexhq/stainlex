import { type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  accepted,
  DeliveryWorld,
  type IDeliveryTestRow,
} from '../test-support/delivery-world.spec-support.js';

/** What becomes of the queue when mail fails (F50, task 1791; design part 2 §10.2). */

const minuteMs = 60_000;
const loginRefused: IStatusMailOutcome = {
  verdict: StatusMailVerdict.pause,
  reason: 'Invalid login: 535 5.7.8 wrong password',
};
const mailboxFull: IStatusMailOutcome = {
  verdict: StatusMailVerdict.tryLater,
  reason: '452 4.2.2 mailbox full',
};
const noSuchUser: IStatusMailOutcome = {
  verdict: StatusMailVerdict.never,
  reason: '550 5.1.1 no such user',
};

let world: DeliveryWorld;

beforeEach(async () => {
  world = await DeliveryWorld.open(20);
  await world.addUpdate('first');
});

afterEach(async () => {
  await world.close();
});

/** Lets so much time go by, and gives how many messages a run then tries. */
async function countTriesAfter(durationMs: number): Promise<number> {
  world.access.clock.advance(durationMs);
  const before = world.provider.mails.length;
  await world.buildSender().run();
  return world.provider.mails.length - before;
}

/** @returns what the queue says of one person. */
async function readPerson(id: string): Promise<IDeliveryTestRow | undefined> {
  return (await world.readQueue()).find(({ line }) => line === `first to ${id}`);
}

/** @returns the counts of the notice, once it is finished. */
async function readCounts(): Promise<unknown> {
  const [notice] = await world.read<{ countsJson: string | null }>(
    "SELECT countsJson FROM notice WHERE id = 'first' AND finishedAt IS NOT NULL",
  );
  return JSON.parse(notice?.countsJson ?? 'null');
}

describe('DeliverySenderService when mail fails (F50, task 1791)', () => {
  it('pauses the whole queue when the login is refused and costs nobody an attempt', async () => {
    world.provider.answerWith(loginRefused);
    const sender = world.buildSender();
    await sender.run();

    expect(world.provider.mails.length).toBeLessThanOrEqual(5);
    const queue = await world.readQueue();
    expect(queue.every(({ attempts, state }) => state === 'waiting' && attempts === 0)).toBe(true);
    expect(await sender.hasWork()).toBe(false);
    expect(world.logLines).toEqual([
      expect.stringMatching(/^Status\/MailPaused: .*535 5\.7\.8 wrong password/),
    ]);
    expect(world.team.alerts).toHaveLength(1);

    // The other server keeps to it too, and it is tried again after 1, 2, 5, then every 10 minutes.
    const other = await world.access.openServer();
    expect(await world.buildSender(other.database).hasWork()).toBe(false);
    for (const waitMinutes of [1, 2, 5, 10, 10]) {
      expect(await countTriesAfter(waitMinutes * minuteMs - 1)).toBe(0);
      expect(await countTriesAfter(1)).toBeGreaterThan(0);
    }
    expect(world.team.alerts).toHaveLength(1);
    expect((await world.readQueue()).every(({ attempts }) => attempts === 0)).toBe(true);
  });

  it('pauses on a daily limit and quotes the provider', async () => {
    const reason = '454 Throttling failure: Daily message quota exceeded.';
    world.provider.answerWith({ verdict: StatusMailVerdict.pause, reason });
    await world.buildSender().run();

    expect(world.team.alerts).toHaveLength(1);
    expect(world.team.alerts[0]?.text).toContain(reason);
    expect(await countTriesAfter(minuteMs - 1)).toBe(0);
  });

  it('starts again with everybody once the provider takes one, and tells the team', async () => {
    world.provider.answerWith(loginRefused);
    await world.buildSender().run();
    world.provider.answerWith(accepted);
    await countTriesAfter(minuteMs);

    expect(await readCounts()).toEqual({ sent: 20 });
    expect((await world.readQueue()).every(({ attempts }) => attempts === 1)).toBe(true);
    expect(world.team.alerts.map(({ title }) => title.split(':')[0])).toEqual([
      ...['Look at this', 'Over'],
    ]);
    // The next trouble begins with a minute again.
    await world.addUpdate('second');
    world.provider.answerWith(loginRefused);
    await countTriesAfter(3 * 3_600_000);
    world.provider.answerWith(accepted);
    expect(await countTriesAfter(minuteMs)).toBeGreaterThan(0);
  });

  it('keeps the pause when a message that was on its way is still taken', async () => {
    const refusedNames = new Set(['p1@example.com', 'p10@example.com']);
    world.provider.answer = ({ to }): IStatusMailOutcome =>
      refusedNames.has(to) ? loginRefused : accepted;
    // One refusal may be about that message alone. Two in a row stop the queue, although three others were on their way.
    expect(await countTriesAfter(0)).toBe(5);
    expect(await readPerson('p1')).toMatchObject({ state: 'waiting', attempts: 0 });
    expect(await countTriesAfter(minuteMs - 1)).toBe(0);

    // Those that were refused go last, so that they never hold up the others.
    expect(await countTriesAfter(1)).toBe(20 - 5 + 2);
    const lastNames = world.provider.mails.slice(-2).map(({ to }) => to);
    expect(new Set(lastNames)).toEqual(refusedNames);
    // Since others have gone meanwhile, the trouble is their own.
    expect(await readPerson('p1')).toMatchObject({ state: 'waiting', attempts: 1 });
  });

  it('tries one address again after 1, 5, 15 and 60 minutes', async () => {
    world.provider.answer = ({ to }): IStatusMailOutcome =>
      to === 'p1@example.com' ? mailboxFull : accepted;
    // The others are not held up.
    expect(await countTriesAfter(0)).toBe(20);
    let attempts = 1;
    for (const waitMinutes of [1, 5, 15, 60, 60]) {
      expect(await readPerson('p1')).toMatchObject({ attempts, state: 'waiting' });
      expect(await countTriesAfter(waitMinutes * minuteMs - 1)).toBe(0);
      expect(await countTriesAfter(1)).toBe(1);
      attempts += 1;
    }
    expect(world.team.alerts).toEqual([]);

    world.provider.answerWith(accepted);
    await countTriesAfter(60 * minuteMs);
    expect(await readCounts()).toEqual({ sent: 20 });
  });

  it('quarantines after a permanent refusal', async () => {
    world.provider.answer = ({ to }): IStatusMailOutcome =>
      to === 'p1@example.com' ? noSuchUser : accepted;
    await world.buildSender().run();

    expect(await readPerson('p1')).toMatchObject({ state: 'refused', reason: noSuchUser.reason });
    const atMs = world.access.clock.now().getTime();
    expect(
      await world.read(
        "SELECT id, state, quarantinedAt FROM subscriber WHERE state <> 'active' OR id = 'p1'",
      ),
    ).toEqual([{ id: 'p1', state: 'quarantined', quarantinedAt: atMs }]);
    expect(await readCounts()).toEqual({ refused: 1, sent: 19 });

    world.provider.mails.length = 0;
    await world.addUpdate('second');
    await world.buildSender().run();
    expect(world.provider.countByAddress().has('p1@example.com')).toBe(false);
    expect(world.provider.mails).toHaveLength(19);
  });

  it('puts nobody aside by the word of a sender that has lost its claim', async () => {
    await world.run("DELETE FROM subscriber WHERE id <> 'p1'");
    const other = world.buildSender((await world.access.openServer()).database);
    world.provider.answer = async (): Promise<IStatusMailOutcome> => {
      world.provider.answerWith(accepted);
      world.passLease();
      await other.run();
      return noSuchUser;
    };
    await world.buildSender().run();

    expect(await readPerson('p1')).toMatchObject({ state: 'sent' });
    expect(await world.read('SELECT state FROM subscriber')).toEqual([{ state: 'active' }]);
  });

  it('sends nothing twice that may have arrived, gives the provider a rest and counts it', async () => {
    const reason = 'no answer to the whole message';
    world.provider.answerWith({ verdict: StatusMailVerdict.uncertain, reason });
    await world.buildSender().run();
    const uncertainCount = world.provider.mails.length;
    expect(uncertainCount).toBeLessThanOrEqual(5);
    expect(world.team.alerts[0]?.text).toContain(reason);
    expect(await countTriesAfter(minuteMs - 1)).toBe(0);

    world.provider.answerWith(accepted);
    await countTriesAfter(1);
    expect(world.provider.countByAddress().size).toBe(20);
    expect(world.provider.mails).toHaveLength(20);
    expect(await readCounts()).toEqual({ sent: 20 - uncertainCount, uncertain: uncertainCount });
    expect(await world.read('SELECT isTold FROM incidentUpdate')).toEqual([{ isTold: 1 }]);
  });

  it('drops what is four hours old and counts it', async () => {
    await world.release();
    // Two are no news for their person any more, which is no loss.
    await world.run("UPDATE subscriber SET state = 'quarantined' WHERE id IN ('p1', 'p2')");
    world.provider.answer = ({ to }): IStatusMailOutcome =>
      to === 'p10@example.com' ? accepted : loginRefused;
    await world.buildSender().run();
    const triedCount = world.provider.mails.length;
    const { clock } = world.access;
    clock.advance(4 * 60 * minuteMs - 1);
    await world.run(`UPDATE mailPause SET untilAt = ${String(clock.now().getTime() + minuteMs)}`);
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(false);

    // It does not wait for the pause to end.
    clock.advance(1);
    expect(await sender.hasWork()).toBe(true);
    await sender.run();
    expect(world.provider.mails).toHaveLength(triedCount);
    expect(await readCounts()).toEqual({ dropped: 2, expired: 17, sent: 1 });
    expect(await sender.hasWork()).toBe(false);
  });

  it('drops at four hours also what was to be tried again later than that', async () => {
    world.provider.answerWith(mailboxFull);
    for (const waitMinutes of [0, 1, 5, 15, 60, 60, 60]) {
      await countTriesAfter(waitMinutes * minuteMs);
    }
    // 3 hours and 21 minutes are over.
    expect(await countTriesAfter(39 * minuteMs - 1)).toBe(0);
    expect(await readCounts()).toBeNull();
    expect(await countTriesAfter(1)).toBe(0);
    expect(await readCounts()).toEqual({ expired: 20 });
  });

  it('believes no pause that a wrong clock has written', async () => {
    const later = world.access.clock.now().getTime() + 30 * 24 * 3_600_000;
    await world.run(
      `INSERT INTO mailPause (channel, since, untilAt, reason) VALUES ('email', ${String(later)}, ${String(later)}, 'x')`,
    );
    await world.buildSender().run();
    expect(await readCounts()).toEqual({ sent: 20 });
    expect(await world.read('SELECT * FROM mailPause')).toEqual([]);
  });
});
