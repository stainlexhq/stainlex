import { StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  FakeMailer,
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';
import { ConfirmMailPartService } from './confirm-mail-part.service.js';

let world: SubscriberWorld;
let mailer: FakeMailer;
let part: ConfirmMailPartService;

beforeEach(async () => {
  world = await SubscriberWorld.open();
  mailer = new FakeMailer();
  part = new ConfirmMailPartService({
    store: world.access.server.store,
    ...{ clock: world.access.clock, mailer, subscriberUrl: subscriberOrigin },
    reportFailure: (line): void => void world.logLines.push(line),
  });
});

afterEach(async () => {
  await world.close();
});

describe('ConfirmMailPartService (F50, task 1786)', () => {
  it('sends each person their own link once', async () => {
    await world.signUp(readerAddress);
    await world.signUp('other@example.com');
    expect(await part.hasDueMail()).toBe(true);
    await part.run();
    await part.run();

    expect(await part.hasDueMail()).toBe(false);
    const subscribers = await world.listSubscribers();
    expect(mailer.mails.map(({ to }) => to)).toEqual([readerAddress, 'other@example.com']);
    subscribers.forEach(({ linkToken }, index) => {
      const { subject, text = '' } = mailer.mails[index] ?? {};
      expect(subject).toBe('Confirm your emails from Acme');
      expect(text).toContain(`${subscriberOrigin}/confirm/${linkToken}\n`);
      expect(text).toContain('If it was not you, ignore this mail.');
    });
  });

  it('tries a mail again after five minutes, and names nobody in the log', async () => {
    await world.signUp(readerAddress);
    mailer.outcome = { verdict: StatusMailVerdict.tryLater, reason: 'greylisted' };
    await part.run();
    expect(await part.hasDueMail()).toBe(false);
    const { id } = await world.readSubscriber();
    expect(world.logLines).toEqual([
      `A confirmation to the subscriber ${id} was not sent yet: greylisted`,
    ]);

    world.access.clock.advance(5 * 60_000);
    mailer.outcome = { verdict: StatusMailVerdict.accepted, reason: null };
    await part.run();
    expect(mailer.mails).toHaveLength(2);
    expect(await world.read('SELECT state, attempts FROM delivery')).toEqual([
      { state: 'sent', attempts: 2 },
    ]);
  });

  it('does not write again to an address that was refused', async () => {
    await world.signUp(readerAddress);
    mailer.outcome = { verdict: StatusMailVerdict.never, reason: '550 no such user' };
    await part.run();
    world.access.clock.advance(3_600_000);
    await part.run();

    expect(mailer.mails).toHaveLength(1);
    expect(await world.read('SELECT state, reason FROM delivery')).toEqual([
      { state: 'refused', reason: '550 no such user' },
    ]);
  });

  it('sends nothing while a restored page waits for an owner', async () => {
    await world.signUp(readerAddress);
    await world.write(
      "INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) VALUES ('page', 'p', 0, 1)",
    );
    expect(await part.hasDueMail()).toBe(false);
    await part.run();
    expect(mailer.mails).toEqual([]);
  });
});
