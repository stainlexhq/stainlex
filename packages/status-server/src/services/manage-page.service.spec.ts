import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { adminDoorStyle } from '../constants/admin-door-style.constant.js';
import {
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

const minuteMs = 60_000;

let world: SubscriberWorld;

/** Asks for the link to a subscription, as the form on a page of the port does. */
async function askForLink(email: string): Promise<Response> {
  const answer = await world.send({
    ...{ method: 'POST', path: '/manage', form: { email } },
    headers: { Origin: subscriberOrigin },
  });
  await world.finishWork();
  return answer;
}

/** Saves another choice on the page of a link. */
function save(
  token: string,
  fields: ReadonlyArray<[string, string]>,
  headers: Record<string, string | null> = {},
): Promise<Response> {
  return world.send({
    ...{ method: 'POST', path: `/manage/${token}`, form: new URLSearchParams([...fields]) },
    headers: { Origin: subscriberOrigin, ...headers },
  });
}

/** @returns the ids of the components in the database. */
async function listChosen(): Promise<string[]> {
  const rows = await world.read<{ componentId: string }>(
    'SELECT componentId FROM subscriberComponent ORDER BY componentId',
  );
  return rows.map(({ componentId }) => componentId);
}

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('ManagePageService (F50, task 1787)', () => {
  it('sends the manage link to the address, not to who typed it', async () => {
    const token = await world.subscribe(readerAddress);
    await world.write("UPDATE delivery SET state = 'sent'");
    const known = await askForLink(' Reader@Example.com');
    const knownText = await known.text();
    const unknown = await askForLink('stranger@example.com');

    expect([known.status, unknown.status]).toEqual([200, 200]);
    expect(knownText).toBe(await unknown.text());
    expect(knownText).toContain('Check your email');
    expect(knownText).not.toMatch(new RegExp(`${token}|reader`, 'i'));
    await world.createMailPart().run();
    expect(world.mailer.mails).toHaveLength(1);
    const [mail] = world.mailer.mails;
    expect(mail).toMatchObject({ to: readerAddress, subject: 'Your status updates about Acme' });
    expect(mail?.text).toContain(`${subscriberOrigin}/manage/${token}\n`);
    expect(mail?.headers).toEqual({
      'List-Unsubscribe': `<${subscriberOrigin}/leave/${token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('sends that link to somebody who signs up again, and changes nothing for them', async () => {
    const token = await world.subscribe(readerAddress);
    await world.write("UPDATE delivery SET state = 'sent'");
    const before = await world.readSubscriber();
    world.access.clock.advance(60 * minuteMs);
    await world.signUp(readerAddress, ['webhooks0001']);
    await world.signUp(readerAddress);

    expect(await world.readSubscriber()).toEqual(before);
    await world.createMailPart().run();
    expect(world.mailer.mails.map(({ text }) => text)).toEqual([
      expect.stringContaining(`/manage/${token}`),
    ]);
  });

  it('lets the person see, export and delete what we hold', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001']);
    await world.write("UPDATE delivery SET state = 'sent'");
    const page = await (await world.send({ path: `/manage/${token}` })).text();
    expect(page).toContain(readerAddress);
    expect(page).toMatch(/value="webhooks0001" checked/);
    expect(page).not.toMatch(/value="paymentsapi1" checked/);
    expect(page).toContain('Acme may send you status updates about these components: Webhooks.');
    expect(page).toContain('2026-01-01 00:00 UTC');
    expect(page).toContain(`<form method="post" action="/leave/${token}">`);

    const file = await world.send({ path: `/manage/${token}?download=json` });
    expect(file.headers.get('Content-Type')).toBe('application/json');
    expect(file.headers.get('Content-Disposition')).toBe('attachment; filename="my-emails.json"');
    const text = await file.text();
    expect(text).not.toContain(token);
    const at = '2026-01-01T00:00:00.000Z';
    expect(JSON.parse(text)).toEqual({
      address: readerAddress,
      isWholePage: false,
      components: ['Webhooks'],
      ...{ signedUpAt: at, confirmedAt: at, refusedSince: null },
      agreed: {
        at,
        text: 'Acme may send you status updates about these components: Webhooks. We write about incidents and planned maintenance only. Every email has a link to leave.',
        source: 'The form on https://status.example.com, confirmed by the link in the email',
        isOwn: true,
      },
      emails: [{ kind: 'confirm', at, state: 'sent', reason: null }],
    });

    await world.leave(token);
    expect(await world.listSubscribers()).toEqual([]);
    expect((await world.send({ path: `/manage/${token}` })).status).toBe(404);
  });

  it('changes the choice, with a new proof of what the person agreed to', async () => {
    const token = await world.subscribe(readerAddress);
    world.access.clock.advance(minuteMs);
    const some = await save(token, [
      ['what', 'some'],
      ['part', 'webhooks0001'],
      ['part', 'oldreports01'],
    ]);
    expect(some.status).toBe(200);
    expect(await some.text()).toMatch(/role="status"[^>]*>Saved\./);
    expect(await listChosen()).toEqual(['webhooks0001']);
    const { confirmedAt, consentJson, isWholePage, state } = await world.readSubscriber();
    expect([isWholePage, state]).toEqual([0, 'active']);
    expect(confirmedAt).toBe(world.access.clock.now().getTime() - minuteMs);
    expect(JSON.parse(consentJson)).toMatchObject({
      at: world.access.clock.now().getTime(),
      text: expect.stringContaining('these components: Webhooks.') as string,
    });

    await save(token, [['what', 'all']]);
    expect(await listChosen()).toEqual([]);
    expect((await world.readSubscriber()).isWholePage).toBe(1);
  });

  it('keeps the choice when the new one is none, and says what is missing', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001']);
    const before = await world.readSubscriber();
    for (const fields of [[['what', 'some']], [], [['what', 'nonsense']]] as Array<
      Array<[string, string]>
    >) {
      const answer = await save(token, fields);
      expect(answer.status).toBe(400);
      expect(await answer.text()).toMatch(
        /role="alert"[^>]*>Choose the whole page or at least one component/,
      );
    }
    expect(await world.readSubscriber()).toEqual(before);
    expect(await listChosen()).toEqual(['webhooks0001']);
  });

  it('shows again what was sent when no component was ticked', async () => {
    const token = await world.subscribe(readerAddress);
    const page = await (await save(token, [['what', 'some']])).text();
    expect(page).toMatch(/value="some" id="only-parts" checked/);
    expect(page).not.toMatch(/value="all" checked/);
  });

  it('has every chosen component in the file, also one that has left the page', async () => {
    const token = await world.subscribe(readerAddress, ['webhooks0001', 'paymentsapi1']);
    await world.access.server.database.writeBatch([
      { sql: "UPDATE component SET archivedAt = 1 WHERE id = 'webhooks0001'", values: [] },
    ]);
    const file = await world.send({ path: `/manage/${token}?download=json` });
    expect(await file.json()).toMatchObject({ components: ['Payments API', 'Webhooks'] });
  });

  it('leaves the room between the fields and the button that the form asks for', () => {
    const room = '.door .subscribe { gap: var(--status-space-4); }';
    // It is as specific as the rule for every form of these pages, so it has to come later.
    expect(adminDoorStyle.indexOf(room)).toBeGreaterThan(
      adminDoorStyle.indexOf('.door :is(form, .door-next)'),
    );
  });

  it('takes a change and a question for the link only from its own pages', async () => {
    const token = await world.subscribe(readerAddress);
    for (const Origin of ['https://evil.example', 'https://status.example.com', null]) {
      expect((await save(token, [['what', 'all']], { Origin })).status).toBe(403);
      const form = { email: readerAddress };
      const headers = { Origin };
      expect((await world.send({ method: 'POST', path: '/manage', form, headers })).status).toBe(
        403,
      );
    }
  });

  it('gives access to one subscription only, and sends the unconfirmed to their button', async () => {
    const token = await world.subscribe(readerAddress);
    await world.subscribe('other@example.com', ['paymentsapi1']);
    await save(token, [
      ['what', 'some'],
      ['part', 'webhooks0001'],
    ]);
    expect(await listChosen()).toEqual(['paymentsapi1', 'webhooks0001']);
    expect(await (await world.send({ path: `/manage/${token}` })).text()).not.toContain('other');

    await world.signUp('new@example.com');
    const { linkToken = '' } = (await world.listSubscribers())[2] ?? {};
    const answer = await world.send({ path: `/manage/${linkToken}` });
    expect([answer.status, answer.headers.get('Location')]).toEqual([303, `/confirm/${linkToken}`]);
    await save(linkToken, [['what', 'all']]);
    expect((await world.listSubscribers())[2]?.state).toBe('unconfirmed');
  });

  it('asks for a whole address, and says of a link that is no more how to get another', async () => {
    const wrong = await askForLink('no address');
    expect(wrong.status).toBe(400);
    expect(await wrong.text()).toContain('action="/manage"');
    const dead = await world.send({ path: '/manage/none' });
    expect(dead.status).toBe(404);
    expect(await dead.text()).toContain('action="/manage"');
  });
});
