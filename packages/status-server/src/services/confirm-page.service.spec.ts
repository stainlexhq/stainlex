import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readerAddress, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';

const dayMs = 24 * 3_600_000;

let world: SubscriberWorld;

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('ConfirmPageService (F50, task 1786)', () => {
  it('confirms by the button, never by a GET', async () => {
    await world.signUp(readerAddress);
    const before = await world.readSubscriber();
    expect(before.state).toBe('unconfirmed');

    for (const method of ['GET', 'HEAD', 'GET']) {
      const answer = await world.send({ method, path: `/confirm/${before.linkToken}` });
      expect(answer.status).toBe(200);
    }
    expect(await world.readSubscriber()).toEqual(before);

    const confirmed = await world.confirm(before.linkToken);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.text()).toContain('<h1>You are signed up</h1>');
    expect((await world.readSubscriber()).state).toBe('active');
  });

  it('records when, what and where the person agreed', async () => {
    await world.signUp(readerAddress, ['webhooks0001', 'paymentsapi1']);
    const { linkToken } = await world.readSubscriber();
    world.access.clock.advance(2 * dayMs);
    const text =
      'Acme may send you status updates about these components: Payments API, Webhooks. We write about incidents and planned maintenance only. Every email has a link to leave.';
    const page = await (await world.send({ path: `/confirm/${linkToken}` })).text();
    expect(page).toContain(`<p class="lead">${text}</p>`);

    await world.confirm(linkToken);

    const nowMs = world.access.clock.now().getTime();
    const { confirmedAt, consentJson, createdAt } = await world.readSubscriber();
    expect(createdAt).toBe(nowMs - 2 * dayMs);
    expect(confirmedAt).toBe(nowMs);
    expect(JSON.parse(consentJson)).toEqual({
      at: nowMs,
      text,
      source: 'The form on https://status.example.com, confirmed by the link in the email',
      isOwn: true,
    });
  });

  it('asks again when the choice is no longer the one on the open page', async () => {
    await world.signUp(readerAddress, ['webhooks0001']);
    const { linkToken } = await world.readSubscriber();
    const page = await (await world.send({ path: `/confirm/${linkToken}` })).text();
    const agreed = /name="agreed" value="([^"]*)"/.exec(page)?.[1] ?? '';
    // Somebody else types the same address meanwhile.
    await world.signUp(readerAddress);

    const asked = await world.press(linkToken, agreed);
    expect(asked.status).toBe(200);
    const text = await asked.text();
    expect(text).toContain('Your choice has changed');
    expect(text).toContain('the whole page');
    expect((await world.readSubscriber()).state).toBe('unconfirmed');
    expect(await (await world.confirm(linkToken)).text()).toContain('You are signed up');
  });

  it('confirms twice without a change, and brings back a dead address', async () => {
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    await world.confirm(linkToken);
    const first = await world.readSubscriber();
    world.access.clock.advance(dayMs);
    expect(await (await world.press(linkToken, 'anything')).text()).toContain('You are signed up');
    expect(await world.readSubscriber()).toEqual(first);

    await world.write("UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5");
    await world.signUp(readerAddress);
    await world.confirm(linkToken);
    expect(await world.readSubscriber()).toMatchObject({ state: 'active', quarantinedAt: null });
  });

  it('forgets that somebody left only when they confirm themselves', async () => {
    const hash = await world.hash(readerAddress);
    await world.write(
      `INSERT INTO suppression (addressHash, at, reason) VALUES ('${hash}', 1, 'left'), ('other', 1, 'left')`,
    );
    const listHashes = async (): Promise<string[]> =>
      (await world.read<{ addressHash: string }>('SELECT addressHash FROM suppression')).map(
        ({ addressHash }) => addressHash,
      );

    await world.signUp(readerAddress);
    expect(await listHashes()).toHaveLength(2);
    await world.confirm((await world.readSubscriber()).linkToken);
    expect(await listHashes()).toEqual(['other']);
  });

  it('reaches somebody who left before with the mail to confirm, while their hash still stands', async () => {
    await world.leave(await world.subscribe(readerAddress));
    world.access.clock.advance(dayMs);
    await world.signUp(readerAddress);

    await world.createMailPart().run();
    expect(world.mailer.mails.map(({ to }) => to)).toEqual([readerAddress]);
    const hashes = 'SELECT addressHash FROM suppression';
    expect(await world.read(hashes)).toEqual([{ addressHash: await world.hash(readerAddress) }]);
    await world.confirm((await world.readSubscriber()).linkToken);
    expect(await world.read(hashes)).toEqual([]);
  });

  it('confirms a component whose name has a line break, which browsers send as two characters', async () => {
    await world.access.server.database.writeBatch([
      {
        sql: "UPDATE component SET name = 'Web' || char(10) || 'hooks' WHERE id = 'webhooks0001'",
        values: [],
      },
    ]);
    await world.signUp(readerAddress, ['webhooks0001']);
    const { linkToken } = await world.readSubscriber();
    const page = await (await world.send({ path: `/confirm/${linkToken}` })).text();
    const agreed = /name="agreed" value="([^"]*)"/.exec(page)?.[1] ?? '';
    expect(agreed).toContain('\n');

    const answer = await world.press(linkToken, agreed.replaceAll('\n', '\r\n'));
    expect(await answer.text()).toContain('You are signed up');
    expect((await world.readSubscriber()).state).toBe('active');
  });

  it('says signed up to both of two presses at once', async () => {
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    const { database } = world.access.server;
    const writeBatch = database.writeBatch.bind(database);
    database.writeBatch = async (batch): Promise<number[]> => {
      // The other press, which has read the same, writes first.
      if (batch.some(({ sql }) => sql.includes('UPDATE subscriber'))) await writeBatch(batch);
      return writeBatch(batch);
    };
    const text = await (await world.confirm(linkToken)).text();
    expect(text).toContain('You are signed up');
    expect(text).not.toContain('Your choice has changed');
  });

  it('says signed up to somebody whose only component has left the page', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001']);
    await world.access.server.database.writeBatch([
      { sql: "UPDATE component SET archivedAt = 1 WHERE id = 'webhooks0001'", values: [] },
    ]);
    const page = await world.send({ path: `/confirm/${token}` });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('You are signed up');

    // A refused address with nothing left to agree to chooses first.
    await world.write("UPDATE subscriber SET state = 'quarantined', quarantinedAt = 5");
    for (const answer of [
      await world.send({ path: `/confirm/${token}` }),
      await world.press(token, ''),
    ]) {
      expect([answer.status, answer.headers.get('Location')]).toEqual([303, `/manage/${token}`]);
    }
  });

  it('takes the button only from its own page', async () => {
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: null }]) {
      expect((await world.confirm(linkToken, headers)).status).toBe(403);
    }
    expect((await world.readSubscriber()).state).toBe('unconfirmed');
  });

  it('says of a link that is no more, or never was, the same', async () => {
    await world.signUp(readerAddress, ['webhooks0001']);
    const { linkToken } = await world.readSubscriber();
    const never = await world.send({ path: `/confirm/${'x'.repeat(43)}` });
    expect(never.status).toBe(404);
    const words = await never.text();
    expect(words).toContain('This link does not work any more');

    // Its one component leaves the page.
    await world.access.server.database.writeBatch([
      { sql: "UPDATE component SET archivedAt = 1 WHERE id = 'webhooks0001'", values: [] },
    ]);
    const gone = await world.send({ path: `/confirm/${linkToken}` });
    expect([gone.status, await gone.text()]).toEqual([404, words]);
    expect((await world.press(linkToken, '')).status).toBe(404);
  });
});
