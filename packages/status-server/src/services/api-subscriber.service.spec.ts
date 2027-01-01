import { DeliveryState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiSubscriber, IApiSubscriberCount } from '../interfaces/i-api-subscriber.js';
import {
  ApiCalls,
  type ITestAnswer,
  type ITestCall,
} from '../test-support/api-calls.spec-support.js';
import { signUpRates } from '../constants/sign-up-rates.constant.js';
import { DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';
import { RateLimitService } from './rate-limit.service.js';

/** `Subscriber` of the REST API reference (version 1.0.0, retrieved 2026-12-30), with the types of an email subscriber. */
const documentedSubscriber = {
  ...{ id: 'string', skip_confirmation_notification: 'boolean', mode: 'string', email: 'string' },
  ...{ endpoint: 'null', phone_number: 'null', phone_country: 'null' },
  ...{ display_phone_number: 'null', obfuscated_channel_name: 'null', workspace_name: 'null' },
  ...{ quarantined_at: 'null', purge_at: 'null', components: 'list', page_access_user_id: 'null' },
  created_at: 'string',
};

/** `SubscriberCountByType` of the same reference. */
const countKeys = ['email', 'sms', 'webhook', 'integration_partner', 'slack', 'teams'];

const ada = 'ada@example.com';

let api: ApiCalls;
let adminKey: string;

beforeEach(async () => {
  api = await ApiCalls.open({ isMailOn: true });
  adminKey = await api.makeKey({ id: 'boss', scope: 'admin' });
});
afterEach(async () => {
  await api.close();
});

/** Makes a call with the key of an owner. */
function call<TBody = IApiSubscriber>({
  headers,
  ...rest
}: ITestCall): Promise<ITestAnswer<TBody>> {
  return api.call<TBody>({ ...rest, headers: { Authorization: `OAuth ${adminKey}`, ...headers } });
}

/** Adds a subscriber by the API. */
function create(
  subscriber: object,
  headers: Record<string, string> = {},
): Promise<ITestAnswer<IApiSubscriber>> {
  return call({ method: 'POST', path: '/subscribers', body: { subscriber }, headers });
}

/** @returns the rows of a query. */
function read<TRow>(sql: string): Promise<TRow[]> {
  return api.screens.access.server.database.readAll<TRow>({ sql, values: [] });
}

/** Writes as a sign-up, a leave or an import would. */
async function write(sql: string): Promise<void> {
  await api.screens.access.server.database.writeBatch([{ sql, values: [] }]);
}

/** Puts people into the database, each as `channel address state`. */
async function addPeople(...people: readonly string[]): Promise<void> {
  for (const [index, line] of people.entries()) {
    const [channel, address, state] = line.split(' ');
    await write(`INSERT INTO subscriber
      (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson, quarantinedAt)
      VALUES ('person${String(index)}', 'page', '${channel ?? ''}', '${address ?? ''}', 'h${String(index)}', '${state ?? ''}', 1,
        't${String(index)}', ${String(100 - index)}, '{}', ${state === 'quarantined' ? '86400000' : 'NULL'})`);
  }
}

/** @returns what a list has, by its addresses. */
async function listAddresses(query: string): Promise<Array<string | null>> {
  const { body } = await call<IApiSubscriber[]>({ path: `/subscribers${query}` });
  return body.map(({ display_phone_number: phone, email }) => email ?? phone);
}

describe('the API for subscribers (F50, task 1795)', () => {
  it('refuses a write key', async () => {
    await addPeople(`email ${ada} active`);
    const calls: ITestCall[] = [
      { path: '/subscribers' },
      { path: '/subscribers/count' },
      { path: '/subscribers/person0' },
      { method: 'POST', path: '/subscribers', body: { subscriber: { email: 'b@example.com' } } },
      { method: 'PATCH', path: '/subscribers/person0', body: {} },
      { method: 'DELETE', path: '/subscribers/person0' },
    ];
    for (const one of calls) {
      const answer = await api.call(one);
      expect([one.method, answer.status]).toEqual([one.method, 403]);
      expect(JSON.stringify(answer.body)).not.toContain('@');
    }
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(1);
  });

  it('asks the person to confirm when one is created', async () => {
    const webhooksId = (await api.screens.find('Webhooks')).id;
    const made = await create({
      ...{ email: ' Ada@Example.com ', component_ids: [webhooksId] },
      // At Statuspage this signs somebody up without their yes.
      skip_confirmation_notification: true,
    });

    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      ...{ email: ada, state: 'unconfirmed', components: [webhooksId] },
      skip_confirmation_notification: false,
    });
    expect(
      await read('SELECT kind, state FROM delivery JOIN notice ON notice.id = noticeId'),
    ).toEqual([{ kind: 'confirm', state: DeliveryState.waiting }]);
    const { access } = api.screens;
    const queue = new DeliveryWorld(access);
    await queue.buildSender().run();
    expect(queue.provider.mails.map(({ to }) => to)).toEqual([ada]);

    // Their own yes says truly where they were asked for.
    const port = await SubscriberWorld.openBeside(access);
    const [row] = await port.listSubscribers();
    await port.confirm(row?.linkToken ?? '');
    const confirmed = await port.readSubscriber();
    expect(confirmed.state).toBe('active');
    expect(JSON.parse(confirmed.consentJson)).toMatchObject({
      source: 'The API of the status page, confirmed by the link in the email',
    });
  });

  it('has every key of the recorded answers', async () => {
    const { body, status } = await create({ email: ada });
    const {
      state,
      whole_page: isWholePage,
      ...made
    } = body as IApiSubscriber & { publishing_problem?: null };
    delete made.publishing_problem;
    const types = Object.entries(made).map(([key, value]: [string, unknown]) => {
      if (value === null) return [key, 'null'];
      return [key, Array.isArray(value) ? 'list' : typeof value];
    });

    expect([status, state, isWholePage]).toEqual([201, 'unconfirmed', true]);
    expect(Object.fromEntries(types)).toEqual(documentedSubscriber);
    const count = await call<IApiSubscriberCount>({ path: '/subscribers/count' });
    expect(Object.keys(count.body)).toEqual(countKeys);
  });

  it('lists and counts by channel, state and text, the first page being 0 as at Statuspage', async () => {
    await addPeople(
      ...[
        'email dan@example.com active',
        `email ${ada} active`,
        'email cy@example.org unconfirmed',
      ],
      ...['email bob@example.com quarantined', 'sms +442079460000 held'],
    );

    expect(await listAddresses('')).toEqual([ada, 'dan@example.com']);
    expect(await listAddresses('?sort_field=created_at&sort_direction=desc')).toEqual([
      ...['dan@example.com', ada],
    ]);
    expect(await listAddresses('?state=all&limit=2&page=1')).toEqual([
      ...['bob@example.com', 'cy@example.org'],
    ]);
    expect(await listAddresses('?state=all&type=sms')).toEqual(['+442079460000']);
    expect(await listAddresses('?q=EXAMPLE.ORG&state=all')).toEqual(['cy@example.org']);
    const [refused] = (await call<IApiSubscriber[]>({ path: '/subscribers?state=quarantined' }))
      .body;
    expect(refused).toMatchObject({
      quarantined_at: '1970-01-02T00:00:00.000Z',
      purge_at: '1970-04-02T00:00:00.000Z',
    });

    const count = async (query: string): Promise<IApiSubscriberCount> =>
      (await call<IApiSubscriberCount>({ path: `/subscribers/count${query}` })).body;
    expect(await count('')).toMatchObject({ email: 2, sms: 0, integration_partner: 0 });
    expect(await count('?state=all')).toMatchObject({ email: 4, sms: 1 });
    expect(await count('?state=all&type=sms')).toMatchObject({ email: 0, sms: 1 });
    expect((await call({ path: '/subscribers?state=held' })).status).toBe(400);
  });

  it('does not take a choice that is gone for the whole page', async () => {
    await addPeople(`email ${ada} active`);
    await write('UPDATE subscriber SET isWholePage = 0');
    expect((await call({ path: '/subscribers/person0' })).body).toMatchObject({
      ...{ components: [], whole_page: false },
    });
  });

  it('changes what somebody hears of, and everything without a list', async () => {
    await addPeople(`email ${ada} active`);
    const webhooksId = (await api.screens.find('Webhooks')).id;
    const change = (body: object): Promise<ITestAnswer<IApiSubscriber>> =>
      call({ method: 'PATCH', path: '/subscribers/person0', body });

    expect((await change({ component_ids: [webhooksId] })).body).toMatchObject({
      ...{ components: [webhooksId], whole_page: false },
    });
    expect(await read('SELECT isWholePage FROM subscriber')).toEqual([{ isWholePage: 0 }]);
    expect((await change({ component_ids: [] })).status).toBe(422);
    expect((await change({ component_ids: ['nowhere'] })).status).toBe(422);
    expect((await change({})).body).toMatchObject({ components: [], whole_page: true });
    expect(await read('SELECT isWholePage FROM subscriber')).toEqual([{ isWholePage: 1 }]);
    expect(await read('SELECT 1 FROM subscriberComponent')).toEqual([]);
    expect(
      await read(
        "SELECT actorKind, actorId, action, targetId FROM change WHERE targetKind = 'subscriber' ORDER BY rowid",
      ),
    ).toEqual([
      { actorKind: 'token', actorId: 'boss', action: 'changeScope', targetId: 'person0' },
      { actorKind: 'token', actorId: 'boss', action: 'changeScope', targetId: 'person0' },
    ]);
  });

  it('deletes somebody, keeps the hash, and never asks them again', async () => {
    const { body: made } = await create({ email: ada });
    const path = `/subscribers/${made.id}`;
    const deleted = await call({ method: 'DELETE', path });

    expect([deleted.status, deleted.body.email]).toEqual([200, ada]);
    expect((await call({ path })).status).toBe(404);
    expect(await read('SELECT reason FROM suppression')).toEqual([{ reason: 'deleted' }]);
    const again = await create({ email: ada });
    expect(again.status).toBe(422);
    expect(JSON.stringify(again.body)).toContain('Only they can sign up again');
    expect(await read('SELECT reason FROM suppression')).toHaveLength(1);
    const details = await read<{ detailJson: string }>(
      "SELECT detailJson FROM change WHERE targetKind = 'subscriber'",
    );
    expect(details).toHaveLength(2);
    expect(JSON.stringify(details)).not.toContain('@');
  });

  it('adds nobody twice for one Idempotency-Key, and asks an address once in ten minutes', async () => {
    const headers = { 'Idempotency-Key': 'add ada' };
    const first = await create({ email: ada }, headers);
    const repeated = await create({ email: ada }, headers);
    expect([repeated.status, repeated.body.id]).toEqual([201, first.body.id]);

    const again = await create({ email: ada });
    expect(again.status).toBe(429);
    expect(again.headers.get('Retry-After')).toBe('600');
    expect(await read('SELECT 1 FROM delivery')).toHaveLength(1);
    await write(`UPDATE subscriber SET state = 'active'`);
    const present = await create({ email: ada });
    expect(present.status).toBe(422);
    expect(JSON.stringify(present.body)).toContain(first.body.id);
  });

  it('refuses an Idempotency-Key that was used for somebody else or something else', async () => {
    const headers = { 'Idempotency-Key': 'import 7' };
    expect((await create({ email: ada }, headers)).status).toBe(201);
    const webhooksId = (await api.screens.find('Webhooks')).id;

    for (const other of [
      { email: 'bob@example.com' },
      { email: ada, component_ids: [webhooksId] },
    ]) {
      const refused = await create(other, headers);
      expect(refused.status).toBe(422);
      expect(JSON.stringify(refused.body)).not.toContain(ada);
    }
    expect(await read('SELECT address FROM subscriber')).toEqual([{ address: ada }]);
  });

  it('keeps no address that a script takes for its Idempotency-Key', async () => {
    const headers = { 'Idempotency-Key': ada };
    const { body: made } = await create({ email: ada }, headers);
    const [{ addressHash } = { addressHash: '' }] = await read<{ addressHash: string }>(
      'SELECT addressHash FROM subscriber',
    );
    await call({ method: 'DELETE', path: `/subscribers/${made.id}`, headers });

    const log = JSON.stringify(await read('SELECT * FROM change'));
    expect(log).not.toContain('@');
    expect(log).not.toContain(addressHash);
  });

  it('asks 500 people an hour at most, tells the team once, and leaves the form on the page open', async () => {
    const { access } = api.screens;
    const rateLimits = new RateLimitService(access.server.store, access.clock);
    for (let count = 1; count < signUpRates.invites.maxRequests; count += 1) {
      await rateLimits.isWithinRate(signUpRates.invites, ['invitePage']);
    }
    expect((await create({ email: ada })).status).toBe(201);

    for (const email of ['bob@example.com', 'cy@example.com']) {
      const refused = await create({ email });
      expect([refused.status, refused.headers.get('Retry-After')]).toEqual([429, '3600']);
      expect(JSON.stringify(refused.body)).toContain('500 people within an hour');
    }
    await expect.poll(() => api.alerts).toHaveLength(1);
    expect(api.alerts[0]?.title).toBe('Adding subscribers by the API is paused');
    expect(JSON.stringify(api.alerts)).not.toContain('@');
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(1);

    const port = await SubscriberWorld.openBeside(access);
    await port.signUp('bob@example.com');
    expect(await read('SELECT 1 FROM subscriber')).toHaveLength(2);
  });

  it('gives everybody who stays once, when others leave while a script reads the list', async () => {
    await addPeople(
      ...['dan', 'ada', 'cy', 'bob', 'eve', 'fay'].map(
        (name) => `email ${name}@example.com active`,
      ),
    );
    const seen: string[] = [];
    let after = '';
    for (;;) {
      const { body } = await call<IApiSubscriber[]>({
        path: `/subscribers?limit=2&after=${after}`,
      });
      if (body.length === 0) break;
      seen.push(...body.map(({ id }) => id));
      after = body.at(-1)?.id ?? '';
      // The last one seen goes too, and it is not missed.
      await write(`DELETE FROM subscriber WHERE id IN ('person0', '${after}')`);
    }

    expect(seen).toEqual(['person0', 'person1', 'person2', 'person3', 'person4', 'person5']);
  });

  it('refuses what is no email subscriber, and everybody while no mail goes out', async () => {
    const bodies = [
      ...[{}, { email: 'nobody' }, { phone_number: '2025550105', phone_country: 'US' }],
      ...[
        { email: ada, endpoint: 'https://example.com/hook' },
        { email: ada, component_ids: [] },
      ],
    ];
    for (const body of bodies) expect((await create(body)).status).toBe(422);
    await write('DELETE FROM mailTest');
    const off = await create({ email: ada });
    expect([off.status, JSON.stringify(off.body)]).toEqual([
      422,
      expect.stringContaining('no status updates go out by email yet'),
    ]);
    expect(await read('SELECT 1 FROM subscriber')).toEqual([]);
  });
});
