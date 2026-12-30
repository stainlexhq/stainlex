import { type IStatusMailOutcome, mailRules, StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { DeliveryRateService } from './delivery-rate.service.js';

let world: DeliveryWorld;

beforeEach(async () => {
  world = await DeliveryWorld.open(3);
});

afterEach(async () => {
  vi.useRealTimers();
  await world.close();
});

/** @returns to whom each message went, with the text of the update it is about. */
function listSent(): string[] {
  return world.provider.mails.map(
    ({ to, text }) => `${to.split('@')[0] ?? ''}: ${/This is (\w+)/.exec(text)?.[1] ?? 'other'}`,
  );
}

describe('DeliverySenderService (F50, task 1790)', () => {
  it('sends one message to each person, and counts them', async () => {
    await world.addUpdate('first');
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(true);
    await sender.run();

    expect(listSent().sort()).toEqual(['p1: first', 'p2: first', 'p3: first']);
    expect(world.provider.mails[0]).toMatchObject({
      subject: 'Acme: Payments fail',
      text: 'Payments fail\n\nInvestigating: This is first.\n\nhttps://status.example.com\n',
    });
    expect(await world.read('SELECT countsJson FROM notice WHERE finishedAt IS NOT NULL')).toEqual([
      { countsJson: '{"sent":3}' },
    ]);
    expect(await world.read('SELECT isTold FROM incidentUpdate')).toEqual([{ isTold: 1 }]);
    expect(await sender.hasWork()).toBe(false);
  });

  it('sends only the newest text to those not yet reached', async () => {
    await world.addUpdate('first');
    const sender = world.buildSender();
    world.provider.answer = async ({ to }): Promise<IStatusMailOutcome> => {
      // While the first message is on its way, the team says more. The provider takes nobody else for now.
      if (to !== 'p1@example.com') return { verdict: StatusMailVerdict.tryLater, reason: null };
      await world.addUpdate('second', 'identified');
      return accepted;
    };
    await sender.run();
    world.provider.mails.length = 0;
    world.provider.answerWith(accepted);
    world.access.clock.advance(3_600_000);
    await sender.run();

    expect(listSent().sort()).toEqual(['p1: second', 'p2: second', 'p3: second']);
    expect(world.provider.mails[0]?.text).toContain(
      'Identified: This is second.\n\nInvestigating: This is first.',
    );
    expect(await world.readStates()).toEqual([
      ...['first to p1: sent', 'first to p2: replaced', 'first to p3: replaced'],
      ...['second to p1: sent', 'second to p2: sent', 'second to p3: sent'],
    ]);
  });

  it('keeps an older update for whoever does not get the newer one', async () => {
    await world.addUpdate('first');
    await world.release();
    await world.addUpdate('second');
    await world.release();
    await world.run("DELETE FROM delivery WHERE noticeId = 'second' AND subscriberId = 'p2'");
    await world.buildSender().run();

    expect(listSent().sort()).toEqual(['p1: second', 'p2: first', 'p3: second']);
  });

  it('tells nobody of trouble that is over by now', async () => {
    await world.addUpdate('first');
    await world.release();
    await world.run("UPDATE incident SET state = 'resolved'");
    await world.buildSender().run();

    expect(world.provider.mails).toEqual([]);
    expect(await world.readStates()).toContain('first to p1: dropped');
  });

  it('sends the text as it is when it is sent, and to who is still there', async () => {
    await world.addUpdate('first');
    await world.release();
    await world.run(
      "UPDATE incidentUpdate SET body = 'This is corrected.'",
      "UPDATE subscriber SET state = 'quarantined' WHERE id = 'p2'",
      "DELETE FROM subscriber WHERE id = 'p3'",
    );
    await world.buildSender().run();

    expect(listSent()).toEqual(['p1: corrected']);
    expect(await world.readStates()).toEqual(['first to p1: sent', 'first to p2: dropped']);
  });

  it('finishes a notice when the last who waited has left', async () => {
    await world.addUpdate('first');
    await world.release();
    await world.run('DELETE FROM subscriber');
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(true);
    await sender.run();
    expect(await sender.hasWork()).toBe(false);
  });

  it.each(['restoredAt', 'behindSince'])('sends nothing while %s is set', async (column) => {
    await world.addUpdate('first');
    await world.release();
    await world.run(
      `INSERT INTO publication (pageId, publisherId, publishedRevision, ${column}) VALUES ('page', 'p', 0, 1)`,
    );
    const sender = world.buildSender();
    expect(await sender.hasWork()).toBe(false);
    await sender.run();
    expect(world.provider.mails).toEqual([]);

    await world.run(`UPDATE publication SET ${column} = NULL`);
    await sender.run();
    expect(world.provider.mails).toHaveLength(3);
  });

  it('stops in the middle of a batch when the page turns out to be behind', async () => {
    await world.addUpdate('first');
    let turnCount = 0;
    const waitForTurn = async (): Promise<void> => {
      turnCount += 1;
      if (turnCount !== 1) return;
      await world.run(
        "INSERT INTO publication (pageId, publisherId, publishedRevision, behindSince) VALUES ('page', 'p', 0, 1)",
      );
    };
    await world.buildSender(undefined, { rate: { waitForTurn } }).run();

    expect(world.provider.mails).toEqual([]);
    expect(await world.readStates()).toContain('first to p1: waiting');
  });

  it('keeps what could not be sent, and names nobody in the log', async () => {
    await world.addUpdate('first');
    world.provider.answer = ({ to }): IStatusMailOutcome => ({
      verdict: to.startsWith('p1') ? StatusMailVerdict.never : StatusMailVerdict.tryLater,
      reason: 'as the provider says',
    });
    const sender = world.buildSender();
    await sender.run();
    expect(await sender.hasWork()).toBe(false);
    expect((await world.readQueue()).map(({ state, attempts }) => [state, attempts])).toEqual([
      ['refused', 1],
      ['waiting', 1],
      ['waiting', 1],
    ]);
    expect(world.logLines).toHaveLength(1);
    expect(world.logLines[0]).toMatch(/subscriber p[23] was not sent yet: as the provider says$/);

    world.access.clock.advance(5 * 60_000);
    world.provider.answerWith(accepted);
    await sender.run();
    expect(await world.readStates()).toEqual([
      ...['first to p1: refused', 'first to p2: sent', 'first to p3: sent'],
    ]);
  });

  it('claims nothing more once the server stops, and notes what was on its way', async () => {
    await world.close();
    world = await DeliveryWorld.open(40);
    await world.addUpdate('first');
    const sender = world.buildSender();
    world.provider.answer = (): IStatusMailOutcome => {
      sender.stop();
      return accepted;
    };
    await sender.run();

    expect(world.provider.mails).toHaveLength(mailRules.connectionCount);
    const states = (await world.readQueue()).map(({ state }) => state);
    expect(states.filter((state) => state === 'sent')).toHaveLength(mailRules.connectionCount);
    expect(states).not.toContain('sending');
  });

  it('holds the rate per second', async () => {
    await world.close();
    world = await DeliveryWorld.open(60);
    await world.addUpdate('first');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { clock } = world.access;
    const sender = world.buildSender(undefined, { rate: new DeliveryRateService(10, 5, clock) });
    const run = sender.run();
    const countsBySecond: number[] = [];
    for (let step = 1; step <= 65; step += 1) {
      for (let turn = 0; turn < 9; turn += 1) await new Promise((done) => setImmediate(done));
      if (step % 10 === 0) countsBySecond.push(world.provider.mails.length);
      clock.advance(100);
      await vi.advanceTimersByTimeAsync(100);
    }
    await run;

    expect(countsBySecond).toEqual([10, 20, 30, 40, 50, 60]);
    // It does not make up for the rest it had.
    clock.advance(60_000);
    const rate = new DeliveryRateService(10, 5, clock);
    await rate.waitForTurn();
    clock.advance(60_000);
    await rate.waitForTurn();
    let hasTurn = false;
    const turn = rate.waitForTurn().then(() => (hasTurn = true));
    await vi.advanceTimersByTimeAsync(99);
    expect(hasTurn).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await turn;
  });
});
