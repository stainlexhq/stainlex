import { pageWords, RetentionService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import {
  pageOrigin,
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

let world: SubscriberWorld;

/** Signs up from a network of its own, so that only the limits beside the one for a network count. */
function signUpFromElsewhere(email: string, index: number): Promise<Response> {
  return world.signUp(email, [], {
    address: `10.${String(index >> 16)}.${String((index >> 8) & 255)}.${String(index & 255)}`,
  });
}

/** Asks for the link to a subscription, and gives the status of the answer. */
async function askForLink(email: string, address: string): Promise<number> {
  const headers = { Origin: subscriberOrigin };
  return (await world.send({ method: 'POST', path: '/manage', form: { email }, headers, address }))
    .status;
}

/** Sends what waits, and counts the mails so far. */
async function countMails(): Promise<number> {
  await world.createMailPart().run();
  return world.mailer.mails.length;
}

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('SignUpLimitService (F50, task 1788)', () => {
  it('sends one confirmation in ten minutes and three a day', async () => {
    await world.close();
    world = await SubscriberWorld.open(true, null, 50_000);
    let tries = 0;
    const flood = async (durationMs: number): Promise<number> => {
      const before = await countMails();
      for (let passedMs = 0; passedMs < durationMs; passedMs += 5 * minuteMs) {
        tries += 1;
        expect((await signUpFromElsewhere(readerAddress, tries)).status).toBe(303);
        await countMails();
        world.access.clock.advance(5 * minuteMs);
      }
      return world.mailer.mails.length - before;
    };

    expect(await flood(10 * minuteMs)).toBe(1);
    expect(await flood(10 * minuteMs)).toBe(1);
    expect(await flood(23 * hourMs)).toBe(1);
    // Never more than three in any 24 hours, not even where two days meet.
    const sentAt = world.mailer.mails.length;
    expect(sentAt).toBe(3);
    world.access.clock.advance(40 * minuteMs);
    expect(await flood(hourMs)).toBeLessThanOrEqual(3);
  });

  it('spreads the day over the last 24 hours, wherever it begins', async () => {
    const send = async (index: number): Promise<number> => {
      await signUpFromElsewhere(readerAddress, index);
      return countMails();
    };
    expect(await send(1)).toBe(1);
    world.access.clock.advance(23 * hourMs);
    expect(await send(2)).toBe(2);
    world.access.clock.advance(20 * minuteMs);
    expect(await send(3)).toBe(3);
    world.access.clock.advance(41 * minuteMs);
    expect(await send(4)).toBe(4);
    world.access.clock.advance(20 * minuteMs);
    expect(await send(5)).toBe(4);
  });

  it('counts an address over leaving, and the links to change by themselves', async () => {
    await world.signUp(readerAddress);
    expect(await countMails()).toBe(1);
    const { linkToken: token } = await world.readSubscriber();
    await world.confirm(token);
    await signUpFromElsewhere(readerAddress, 1);
    await signUpFromElsewhere(readerAddress, 2);
    expect(await countMails()).toBe(2);
    expect(world.mailer.mails[1]?.subject).toBe('Your status updates about Acme');
    await world.leave(token);
    await signUpFromElsewhere(readerAddress, 3);
    expect(await countMails()).toBe(2);
  });

  it('keeps the newest choice when no mail goes, so that the link of the first one shows it', async () => {
    await world.signUp(readerAddress);
    await countMails();
    await world.signUp(readerAddress, ['webhooks0001']);
    expect(await countMails()).toBe(1);
    const { linkToken } = await world.readSubscriber();
    const page = await (await world.send({ path: `/confirm/${linkToken}` })).text();
    expect(page).toContain('these components: Webhooks.');
  });

  it('stops an IP address after ten in an hour', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      // The office's own proxy, and a caller who writes another address before it each time.
      const headers = { 'X-Forwarded-For': `198.51.100.${String(index)}, 203.0.113.9` };
      const answer = await world.signUp(`p${String(index)}@example.com`, [], { headers });
      statuses.push(answer.status);
      if (answer.status === 429) {
        expect(answer.headers.get('Retry-After')).toBe('3600');
        const page = await answer.text();
        expect(page).toContain('Try again in 60 minutes');
        expect(page).toContain('RSS and Atom feeds work meanwhile');
        expect(page).toContain(`href="${pageOrigin}/"`);
      }
    }
    expect(statuses.lastIndexOf(303)).toBe(9);
    expect((await signUpFromElsewhere('other@example.com', 1)).status).toBe(303);
    world.access.clock.advance(hourMs);
    const address = '203.0.113.9';
    expect((await world.signUp('later@example.com', [], { address })).status).toBe(303);
  });

  it('locks nobody out for mistyped addresses, and says what to do when no mail comes', async () => {
    for (let index = 0; index < 12; index += 1) {
      expect((await world.signUp('no address')).status).toBe(400);
      expect(await askForLink('no address', '192.0.2.1')).toBe(400);
    }
    expect((await world.signUp(readerAddress)).status).toBe(303);
    expect(pageWords.signUp.sent).toContain('try again in ten minutes');
    expect(subscriberWords.linkAsked.text).toContain('try again in ten minutes');
  });

  it('counts an IPv6 network as one, and the questions for a link apart from the sign-ups', async () => {
    for (let host = 1; host <= 10; host += 1) {
      const address = `2001:db8:0:1::${String(host)}`;
      await world.signUp(`p${String(host)}@example.com`, [], { address });
    }
    const address = '2001:db8:0:1:ffff::1';
    expect((await world.signUp('last@example.com', [], { address })).status).toBe(429);
    for (let host = 1; host <= 10; host += 1) {
      expect(await askForLink(readerAddress, `2001:db8:0:1:eeee::${String(host)}`)).toBe(200);
    }
    expect(await askForLink(readerAddress, address)).toBe(429);
    expect(await askForLink(readerAddress, '2001:db8:0:2::1')).toBe(200);
  });

  it('pauses sign-up after 500 confirmations an hour and tells the team', async () => {
    await world.close();
    world = await SubscriberWorld.open(true, null, 50_000);
    const token = await world.subscribe(readerAddress);
    for (let index = 1; index < 500; index += 1) {
      const answer = await signUpFromElsewhere(`p${String(index)}@example.com`, index);
      expect(answer.status).toBe(303);
    }
    expect(world.alerts).toEqual([]);
    world.access.clock.advance(20 * minuteMs);

    const headers = { Accept: 'application/json' };
    for (const [index, email] of [readerAddress, 'p1@example.com', 'new@example.com'].entries()) {
      const address = `192.0.2.${String(100 + index)}`;
      const answer = await world.signUp(email, [], { headers, address });
      expect([answer.status, answer.headers.get('Retry-After')]).toEqual([429, '2400']);
    }
    expect(world.alerts).toEqual([
      {
        title: 'Sign-up for status updates is paused',
        text: 'There were 500 sign-ups within an hour, which looks like abuse. It goes on by itself at 2026-01-01 01:00 UTC. The links in emails work meanwhile, also those to leave.',
        link: null,
      },
    ]);
    expect(world.logLines).toHaveLength(1);
    expect((await world.leave(token)).status).toBe(200);

    world.access.clock.advance(40 * minuteMs);
    expect((await signUpFromElsewhere('new@example.com', 600)).status).toBe(303);
  }, 60_000);

  it.each([
    [undefined, 50],
    [60, 30],
  ])(
    'takes half of what the provider sends in a day (%j), and tells the team once',
    async (perDay, most) => {
      await world.close();
      world = await SubscriberWorld.open(true, null, perDay);
      for (let index = 0; index < most; index += 1) {
        const answer = await signUpFromElsewhere(`p${String(index)}@example.com`, index);
        expect(answer.status).toBe(303);
        world.access.clock.advance(10 * minuteMs);
      }
      expect(world.alerts).toEqual([]);
      for (let index = 0; index < 3; index += 1) {
        const answer = await signUpFromElsewhere('late@example.com', 1_000 + index);
        expect(answer.status).toBe(429);
        expect(await answer.text()).toContain(' hours. The RSS');
        world.access.clock.advance(hourMs);
      }
      expect(world.alerts.map(({ title }) => title)).toEqual([
        'Sign-up for status updates is paused for the day',
      ]);
      expect(world.alerts[0]?.text).toContain(`There were ${String(most)} sign-ups`);
      expect(world.alerts[0]?.text).toContain('by itself at 2026-01-02 00:00 UTC');
      expect(world.logLines).toEqual([expect.stringContaining(`${String(most)} in 24 hours`)]);

      const headers = { Accept: 'application/json' };
      const answer = await world.signUp('late@example.com', [], { headers, address: '192.0.2.9' });
      expect(answer.status).toBe(429);
      // The script of the page may read how long it lasts, and says so.
      expect(answer.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
      expect(Number(answer.headers.get('Retry-After'))).toBeGreaterThan(3_600);

      world.access.clock.advance(24 * hourMs);
      expect((await signUpFromElsewhere('late@example.com', 2_000)).status).toBe(303);
    },
  );

  it('counts the mails to one mailbox whatever its tag is, and keeps the address as it was typed', async () => {
    await signUpFromElsewhere('ada+one@example.com', 1);
    await signUpFromElsewhere('ada+two@example.com', 2);
    await signUpFromElsewhere('ada@example.com', 3);
    await signUpFromElsewhere('grace+one@example.com', 4);
    await countMails();
    expect(world.mailer.mails.map(({ to }) => to)).toEqual([
      'ada+one@example.com',
      'grace+one@example.com',
    ]);
    const addresses = (await world.listSubscribers()).map(({ address }) => address);
    expect(addresses).toContain('ada+two@example.com');
  });

  it('drops a form with the hidden field filled', async () => {
    const form = { email: readerAddress, what: 'all', topic: 'Cheap watches' };
    const origin = { Origin: pageOrigin };
    const sent = await world.send({ method: 'POST', path: '/subscribe', form, headers: origin });
    await world.finishWork();
    expect([sent.status, sent.headers.get('Location')]).toEqual([303, `${pageOrigin}/#check-mail`]);
    expect(await world.listSubscribers()).toEqual([]);

    await world.send({
      ...{ method: 'POST', path: '/subscribe', form: { ...form, topic: '' } },
      headers: origin,
    });
    await world.finishWork();
    expect(await world.listSubscribers()).toHaveLength(1);
  });

  it('forgets the hashed addresses after 24 hours', async () => {
    await world.signUp(readerAddress, [], { address: '203.0.113.9' });
    const kept = await world.read('SELECT * FROM rateCount');
    expect(kept.length).toBeGreaterThan(2);
    expect(JSON.stringify(kept)).not.toMatch(/reader|203\.0/);
    expect(JSON.stringify(kept)).not.toContain(await world.hash(readerAddress));

    const retention = new RetentionService(world.access.server.store, world.access.clock);
    world.access.clock.advance(24 * hourMs - 1);
    await retention.deleteOldRows('page');
    expect(await world.read('SELECT * FROM rateCount')).toHaveLength(kept.length);
    world.access.clock.advance(1);
    await retention.deleteOldRows('page');
    expect(await world.read('SELECT * FROM rateCount')).toEqual([]);
  });
});
