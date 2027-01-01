import { type IStatusDatabase, type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { afterEach, describe, expect, it } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';

/** One message, or one cause, that must not hold up the queue, and what the team hears of mail that is lost (F50, task 1791). */

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const refusal: IStatusMailOutcome = { verdict: StatusMailVerdict.pause, reason: '421 go away' };
const mailboxFull: IStatusMailOutcome = {
  verdict: StatusMailVerdict.tryLater,
  reason: '452 4.3.1 no room',
};

let world: DeliveryWorld;

/** Queues the link of a new person for each address, as their sign-ups do. */
async function signUp(...names: readonly string[]): Promise<void> {
  const now = String(world.access.clock.now().getTime());
  for (const name of names) {
    await world.run(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES ('${name}', 'page', 'email', '${name}@bad.example', '${name}', 'unconfirmed', 1, '${name}', ${now}, '{}')`,
      `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
        VALUES ('link ${name}', 'page', 'subscriber', '${name}', 'confirm', '${name}', 1, '{}', ${now}, ${now})`,
      `INSERT INTO delivery (noticeId, subscriberId, state, dueAt) VALUES ('link ${name}', '${name}', 'waiting', ${now})`,
    );
  }
}

/** Refuses whoever is at `bad.example`, in words that are about every message. */
function refuseBadOnes(): void {
  world.provider.answer = ({ to }): IStatusMailOutcome =>
    to.endsWith('@bad.example') ? refusal : accepted;
}

/** Lets time go by, and then runs a sender as long as there is work; gives how many messages the provider saw. */
async function countTriesAfter(durationMs: number): Promise<number> {
  world.access.clock.advance(durationMs);
  const before = world.provider.mails.length;
  const sender = world.buildSender();
  if (await sender.hasWork()) await sender.run();
  return world.provider.mails.length - before;
}

/** @returns how many deliveries of a notice were sent. */
async function countSent(noticeId: string): Promise<number> {
  return (await world.readStates()).filter(
    (line) => line.startsWith(`${noticeId} to`) && line.endsWith(': sent'),
  ).length;
}

afterEach(async () => {
  await world.close();
});

describe('one message that the provider refuses as if it were all (F50, task 1791)', () => {
  it('holds up nobody, although it comes first', async () => {
    world = await DeliveryWorld.open(200);
    await signUp('daily');
    await world.addWaiting('first');
    refuseBadOnes();
    await countTriesAfter(0);
    expect(await countSent('first')).toBe(200);

    // The others go, so what it met is its own: it waits like any other message that failed, and stops nothing.
    await countTriesAfter(minuteMs);
    await world.addWaiting('second');
    await countTriesAfter(0);
    expect(await countSent('second')).toBe(200);
    expect(world.team.alerts).toEqual([]);
  });

  it('holds up nobody who comes later, although it was alone for hours', async () => {
    world = await DeliveryWorld.open(20);
    await signUp('daily');
    refuseBadOnes();
    for (const waitMinutes of [0, 1, 2, 5, 10, 10]) {
      expect(await countTriesAfter(waitMinutes * minuteMs)).toBe(1);
    }
    await world.addWaiting('first');
    await countTriesAfter(0);
    expect(await countSent('first')).toBe(20);
  });

  it('holds up the others for some minutes at most when there are many of them', async () => {
    world = await DeliveryWorld.open(200);
    await signUp(...Array.from({ length: 20 }, (_, number) => `daily${String(number)}`));
    await world.addWaiting('first');
    refuseBadOnes();
    for (let minute = 0; minute < 5; minute += 1) await countTriesAfter(minuteMs);
    expect(await countSent('first')).toBe(200);
  });

  it('tries one message at a time while nobody knows whether the provider is back', async () => {
    world = await DeliveryWorld.open(50);
    await world.addWaiting('first');
    const answer = { verdict: StatusMailVerdict.uncertain, reason: 'no answer' };
    world.provider.answerWith(answer);
    expect(await countTriesAfter(0)).toBeLessThanOrEqual(5);
    for (const waitMinutes of [1, 2, 5, 10]) {
      expect(await countTriesAfter(waitMinutes * minuteMs)).toBe(1);
    }
    world.provider.answerWith(accepted);
    expect(await countTriesAfter(10 * minuteMs)).toBeGreaterThan(30);
  });
});

describe('mail that is lost (F50, task 1791)', () => {
  it('tells the team once that no test has passed, with the count, however many pieces it is', async () => {
    world = await DeliveryWorld.open(2_500);
    await world.addWaiting('first');
    const parts = { sendSwitch: { isOn: (): Promise<boolean> => Promise.resolve(false) } };
    world.access.clock.advance(4 * hourMs);
    await world.buildSender(undefined, parts).run();

    expect(world.team.alerts).toHaveLength(1);
    expect(world.team.alerts[0]?.text).toContain('2500');
    expect(world.team.alerts[0]?.text).toContain('test email');

    // The same goes on, and is not told again.
    await world.addWaiting('second');
    world.access.clock.advance(4 * hourMs);
    await world.buildSender(undefined, parts).run();
    expect(await world.readStates()).toContain('second to p1: expired');
    expect(world.team.alerts).toHaveLength(1);

    await world.addWaiting('third');
    await world.buildSender().run();
    expect(world.team.alerts.map(({ title }) => title.split(':')[0])).toEqual([
      ...['Look at this', 'Over'],
    ]);
  }, 60_000);

  it('tells the team once what the provider said to everybody', async () => {
    world = await DeliveryWorld.open(30);
    await world.addWaiting('first');
    world.provider.answerWith(mailboxFull);
    await countTriesAfter(0);
    await countTriesAfter(4 * hourMs);

    expect(world.team.alerts).toHaveLength(1);
    expect(world.team.alerts[0]?.text).toContain('30');
    expect(world.team.alerts[0]?.text).toContain('452 4.3.1 no room');
    expect(world.logLines.filter((line) => line.startsWith('Status/'))).toHaveLength(1);
  });

  it('does not count what is held since the start before a pass has compared the page', async () => {
    world = await DeliveryWorld.open(3);
    await world.addWaiting('old');
    await signUp('late');
    world.access.clock.advance(5 * hourMs);
    world.gate.isOpen = false;
    const sender = world.buildSender();
    // An old link is not held like the others, so it has to go before it is sent.
    await sender.run();
    expect(await world.readStates()).toContain('link late to late: expired');
    expect(world.provider.mails).toEqual([]);
    world.team.alerts.length = 0;
    expect(await sender.hasWork()).toBe(false);
    expect(await world.readStates()).toContain('old to p1: waiting');
    expect(world.team.alerts).toEqual([]);

    world.gate.isOpen = true;
    expect(await sender.hasWork()).toBe(true);
    await sender.run();
    expect(await world.readStates()).toContain('old to p1: expired');
  });
});

describe('a run of the sender (F50, task 1790)', () => {
  it('ends when all that is due waits for a newer update that is not out yet', async () => {
    world = await DeliveryWorld.open(60);
    await world.addWaiting('first', 'second');
    // It goes out once more, as when a component joins, and waits for the page.
    await world.run(
      `UPDATE notice SET fannedOutAt = NULL, detailJson = '{"revision":9,"componentIds":[]}' WHERE id = 'second'`,
      'UPDATE delivery SET newerNoticeId = NULL',
    );
    await signUp('new');
    const { database } = world.access.server;
    let readCount = 0;
    const counted: IStatusDatabase = {
      readAll: (statement) => {
        readCount += 1;
        // Without this the test itself would hang: the run never lets go of the process.
        if (readCount > 1_000) throw new Error('The run does not end.');
        return database.readAll(statement);
      },
      writeBatch: (statements) => database.writeBatch(statements),
      backUp: () => database.backUp(),
    };
    await world.buildSender(counted).run();
    expect(world.provider.mails.map(({ to }) => to)).toEqual(['new@bad.example']);
  });
});
