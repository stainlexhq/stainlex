import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  pageOrigin,
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

const yearMs = 365 * 24 * 3_600_000;

/** Every table that can know a person. */
const personalTables = ['subscriber', 'subscriberComponent', 'delivery', 'notice'];

let world: SubscriberWorld;

/** @returns everything the database holds outside the page, as one text. */
async function readEverything(): Promise<string> {
  const tables = [...personalTables, 'suppression', 'rateCount', 'change'];
  const rows = await Promise.all(tables.map((table) => world.read(`SELECT * FROM ${table}`)));
  return JSON.stringify(rows);
}

/** Queues a message about an incident to everybody, as task 1789 will. */
async function queueNews(): Promise<void> {
  await world.write(`INSERT INTO notice
    (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
    VALUES ('news', 'page', 'incident', 'incident', 'update', 'news', 1, '{}', 0)`);
  await world.write(`INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
    SELECT 'news', id, 'waiting', 0 FROM subscriber`);
}

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('LeaveService (F50, task 1787)', () => {
  it('leaves by one POST with no cookie and no redirect', async () => {
    const token = await world.subscribe(readerAddress);
    const answer = await world.leave(token);

    expect(answer.status).toBe(200);
    expect(answer.headers.get('Location')).toBeNull();
    expect(answer.headers.get('Set-Cookie')).toBeNull();
    expect(await answer.text()).toContain('<h1>You get no more status updates</h1>');
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('takes the click of a person, of a mail program and of a web mail on another site', async () => {
    const senders: ReadonlyArray<Record<string, string>> = [
      { Origin: subscriberOrigin, 'Sec-Fetch-Site': 'same-origin' },
      { Origin: 'null' },
      { Origin: 'https://mail.example.org', 'Sec-Fetch-Site': 'cross-site' },
    ];
    for (const headers of senders) {
      const token = await world.subscribe(readerAddress);
      expect((await world.leave(token, headers)).status).toBe(200);
      expect(await world.listSubscribers()).toEqual([]);
    }
    const token = await world.subscribe('empty@example.com');
    const withoutForm = { method: 'POST', path: `/leave/${token}`, headers: { Origin: null } };
    expect((await world.send(withoutForm)).status).toBe(200);
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('does not leave on a GET', async () => {
    const token = await world.subscribe(readerAddress);
    const before = await world.readSubscriber();
    for (const method of ['GET', 'HEAD', 'GET']) {
      const page = await world.send({ method, path: `/leave/${token}` });
      expect(page.status).toBe(200);
      if (method === 'GET') expect(await page.text()).toMatch(/<form method="post"><button/);
    }
    expect(await world.readSubscriber()).toEqual(before);
    expect(await world.read('SELECT * FROM suppression')).toEqual([]);
  });

  it('deletes the row and keeps only a keyed hash', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001']);
    await world.subscribe('other@example.com', ['paymentsapi1']);
    await queueNews();
    const hash = await world.hash(readerAddress);
    const { id } = (await world.listSubscribers())[0] ?? {};
    await world.leave(token);

    expect(await world.read('SELECT * FROM suppression')).toEqual([
      {
        ...{ addressHash: hash, at: world.access.clock.now().getTime(), reason: 'left' },
        recordedAt: null,
      },
    ]);
    const left = await readEverything();
    for (const trace of [readerAddress, token, id ?? 'no id']) expect(left).not.toContain(trace);
    expect(left).toContain('other@example.com');
    expect(await world.read('SELECT noticeId FROM delivery')).toContainEqual({ noticeId: 'news' });
  });

  it('works with a link from last year', async () => {
    const token = await world.subscribe(readerAddress);
    await world.write("UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5");
    world.access.clock.advance(yearMs);
    await world.signUp(readerAddress);
    await world.confirm(token);

    expect((await world.leave(token)).status).toBe(200);
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('says the same well the second time, and to a link that never was', async () => {
    const token = await world.subscribe(readerAddress);
    await world.leave(token);
    const again = await world.leave(token);
    const never = await world.leave('x'.repeat(43));

    expect([again.status, never.status]).toEqual([200, 200]);
    const text = await again.text();
    expect(text).toContain('Nobody gets status updates by this link');
    expect(text).toContain('action="/manage"');
    expect(await never.text()).toBe(text);
    expect(await world.read('SELECT * FROM suppression')).toHaveLength(1);
  });

  it('sends nothing after somebody left, not even what is being sent now', async () => {
    const token = await world.subscribe(readerAddress);
    await world.signUp('first@example.com');
    await world.signUp('second@example.com');
    const second = (await world.listSubscribers())[2]?.linkToken ?? '';
    const send = world.mailer.send.bind(world.mailer);
    let noteSent = (): void => undefined;
    const firstIsSent = new Promise<void>((resolve) => (noteSent = resolve));
    world.mailer.send = async (mail): ReturnType<typeof send> => {
      await world.leave(token);
      await world.leave(second);
      noteSent();
      return send(mail);
    };
    // The next message has its turn while the first one is on its way.
    const waitForTurn = vi.fn(() => firstIsSent).mockResolvedValueOnce();
    await world.write('UPDATE delivery SET dueAt = dueAt + 1');
    await world.write(
      "UPDATE delivery SET dueAt = 0 WHERE subscriberId = (SELECT id FROM subscriber WHERE address = 'first@example.com')",
    );
    world.access.clock.advance(1_000);
    await world.createMailPart({ rate: { waitForTurn } }).run();

    expect(world.mailer.mails.map(({ to }) => to)).toEqual(['first@example.com']);
  });

  it('works while no limit has room and a restored page waits for an owner', async () => {
    const token = await world.subscribe(readerAddress);
    for (let count = 0; count < 301; count += 1) await world.send({ path: '/confirm/x' });
    expect((await world.send({ path: '/confirm/x' })).status).toBe(429);
    await world.write(
      "INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) VALUES ('page', 'p', 0, 1)",
    );

    expect((await world.send({ path: `/leave/${token}` })).status).toBe(200);
    expect((await world.leave(token)).status).toBe(200);
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('shows the button even while the database cannot be read', async () => {
    world.access.server.database.readAll = (): never => {
      throw new Error('disk I/O error');
    };
    const page = await world.send({ path: '/leave/any' });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Stop these updates');
  });

  it('leaves without mail, on a port that signs nobody up', async () => {
    await world.subscribe(readerAddress);
    const { addressHash, consentJson, linkToken } = await world.readSubscriber();
    await world.close();
    world = await SubscriberWorld.open(false);
    await world.write(`INSERT INTO subscriber
      (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
      VALUES ('old', 'page', 'email', '${readerAddress}', '${addressHash}', 'active', 1, '${linkToken}', 0, '${consentJson}')`);

    expect((await world.signUp('new@example.com')).status).toBe(404);
    expect((await world.send({ path: `/manage/${linkToken}` })).status).toBe(200);
    expect((await world.leave(linkToken)).status).toBe(200);
    expect(await (await world.leave(linkToken)).text()).not.toContain('action="/manage"');
    expect(await world.listSubscribers()).toEqual([]);
  });

  it('gives its token to nobody: no log, no other host, no team style', async () => {
    const token = await world.subscribe(readerAddress);
    await world.access.server.database.writeBatch([
      {
        sql: "UPDATE page SET settingsJson = json_set(settingsJson, '$.customCss', 'body{color:red}', '$.customHeaderHtml', '<b>Team</b>')",
        values: [],
      },
    ]);
    for (const path of [`/leave/${token}`, `/manage/${token}`, `/confirm/${token}`]) {
      const page = await world.send({ path });
      expect(page.headers.get('Referrer-Policy')).toBe('same-origin');
      expect(page.headers.get('Cache-Control')).toBe('no-store');
      expect(page.headers.get('Access-Control-Allow-Origin')).toBeNull();
      expect(page.headers.get('Content-Security-Policy')).toContain("script-src 'self'");
      const text = await page.text();
      const markup = text.toLowerCase();
      const unwanted = ['<script', '<style', '<b>team', 'color:red'];
      expect(unwanted.filter((piece) => markup.includes(piece))).toEqual([]);
      const hosts = [...text.matchAll(/(?:src|href|action)="(https?:\/\/[^/"]+)/g)];
      expect(hosts.every(([, host]) => host === pageOrigin)).toBe(true);
    }
    world.access.server.database.writeBatch = (): never => {
      throw new Error(`no such row: ${token}`);
    };
    expect((await world.leave(token)).status).toBe(500);
    expect(world.logLines.length).toBeGreaterThan(0);
    expect(world.logLines.join()).not.toContain(token);
  });
});
