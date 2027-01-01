import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openstatusSummary } from '../../../status/src/test-support/linked-answers.spec-support.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import type { IApiChangeResult } from '../interfaces/i-api-component.js';
import type { IApiError } from '../interfaces/i-api-error.js';
import type { IApiFoundPages, IApiLinkedPage } from '../interfaces/i-api-linked-page.js';
import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';
import { FakeGuardedFetch } from '../test-support/fake-guarded-fetch.spec-support.js';

const { refusals } = linkedPageWords.found;
const path = '/linked-pages';

let api: ApiCalls;
let guardedFetch: FakeGuardedFetch;

beforeEach(async () => {
  guardedFetch = new FakeGuardedFetch();
  guardedFetch.rules.set('silent.example.com', () => ({ text: '<!doctype html>' }));
  guardedFetch.rules.set('cards.example.com', () => ({ text: openstatusSummary }));
  api = await ApiCalls.open({ guardedFetch });
});

afterEach(async () => {
  await api.close();
});

/** Adds a page to the status hub. */
function add(
  fields: object,
  headers: Record<string, string> = {},
): Promise<ITestAnswer<IApiLinkedPage & IApiChangeResult & IApiError>> {
  return api.call({ method: 'POST', path, body: { linked_page: fields }, headers });
}

/** @returns the names on the list, in its order. */
async function listNames(): Promise<string[]> {
  return (await api.call<IApiLinkedPage[]>({ path })).body.map(({ name }) => name);
}

describe('the API of the status hub (F50, task 1859)', () => {
  it('adds a page with a write key and refuses a read key', async () => {
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const asViewer = { Authorization: `Bearer ${readKey}` };
    expect((await add({ url: 'cards.example.com' }, asViewer)).status).toBe(403);
    expect(guardedFetch.requests).toEqual([]);

    const made = await add({ url: 'cards.example.com/history', group: 'Take payments' });

    expect(made.status).toBe(201);
    expect(made.body).toEqual({
      ...{ id: made.body.id, page_id: 'page', name: 'Example', url: 'https://cards.example.com' },
      ...{ group: 'Take payments', position: 0, is_read: true, status: 'degraded_performance' },
      ...{ since: '2026-01-01T00:00:00.000Z', problem: null, publishing_problem: null },
      ...{ created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
    });
    const list = await api.call<IApiLinkedPage[]>({ path, headers: asViewer });
    const { publishing_problem: _problem, ...saved } = made.body;
    expect(list.body).toEqual([saved]);
    expect((await api.call({ path: `${path}/${saved.id}`, headers: asViewer })).body).toEqual(
      saved,
    );
  });

  it('adds a page without a state only as a link', async () => {
    const refused = await add({ url: 'silent.example.com' });
    expect(refused.status).toBe(422);
    expect(refused.body.message).toContain('`is_read`');
    guardedFetch.requests.splice(0);

    const link = await add({ url: 'silent.example.com', name: 'Cloud', is_read: false });

    expect(link.body).toMatchObject({ name: 'Cloud', is_read: false, status: null, since: null });
    // With a name there is nothing to ask the page for.
    expect(guardedFetch.requests).toEqual([]);
  });

  it('refuses our own hosts and a page that is there, when one is added and when it changes', async () => {
    const { body: first } = await add({ url: 'one.example.com', name: 'One' });
    const { body: second } = await add({ url: 'two.example.com', name: 'Two' });
    expect(first.id).not.toBe(second.id);
    const reasons = new Map([
      ['status.example.com', refusals.thisPage],
      ['https://admin.example.com/people', refusals.admin],
      ['one.example.com', 'already'],
      ['http://10.0.0.1', 'address'],
    ]);

    for (const [url, reason] of reasons) {
      const link = await add({ url, name: 'X', is_read: false });
      const change = await api.call<IApiError>({
        ...{ method: 'PATCH', path: `${path}/${second.id}`, body: { linked_page: { url } } },
      });
      expect([url, link.status, change.status]).toEqual([url, 422, 422]);
      expect(link.body.message).toContain(reason);
      expect(change.body.message).toContain(reason);
    }
    expect((await add({ url: 'status.example.com' })).body.message).toContain(refusals.thisPage);
    expect(await listNames()).toEqual(['One', 'Two']);
  });

  it('changes what is sent and nothing else, and moves a page', async () => {
    for (const name of ['One', 'Two', 'Three']) await add({ url: `${name}.example.com`, name });
    const [{ id = '' } = {}] = (await api.call<IApiLinkedPage[]>({ path })).body;
    const change = (fields: object, method = 'PATCH'): Promise<ITestAnswer<IApiLinkedPage>> =>
      api.call({ method, path: `${path}/${id}`, body: { linked_page: fields } });

    const moved = await change({ group: 'Suppliers', position: 2 });
    expect(moved.body).toMatchObject({ name: 'One', group: 'Suppliers', position: 2 });
    expect(moved.body.status).toBe('operational');
    expect(await listNames()).toEqual(['Two', 'Three', 'One']);

    expect((await change({ group: null, position: 0 }, 'PUT')).body).toMatchObject({ group: null });
    expect(await listNames()).toEqual(['One', 'Two', 'Three']);
    expect((await change({ url: 'other.example.com' })).body).toMatchObject({ status: 'unknown' });
    expect((await change({ position: 'x' })).status).toBe(422);
    expect((await change({ name: '' })).status).toBe(422);
  });

  it('removes a page', async () => {
    const { body } = await add({ url: 'one.example.com' });
    const removal = { method: 'DELETE', path: `${path}/${body.id}` };

    expect((await api.call(removal)).status).toBe(204);
    expect((await api.call(removal)).status).toBe(404);
    expect(await listNames()).toEqual([]);
  });

  it('adds nothing twice when a call is repeated', async () => {
    const headers = { 'Idempotency-Key': 'add-cards' };
    const first = await add({ url: 'cards.example.com', position: 0 }, headers);
    const again = await add({ url: 'cards.example.com', position: 0 }, headers);

    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body.id).toBe(first.body.id);
    expect(await listNames()).toHaveLength(1);
  });

  it('looks pages up and saves nothing', async () => {
    await add({ url: 'one.example.com' });
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const preview = { method: 'POST', path: `${path}/preview` };
    const addresses = ['Cards.example.com', 'silent.example.com', 'one.example.com', 'nonsense'];
    const asViewer = { Authorization: `Bearer ${readKey}` };
    expect((await api.call({ ...preview, body: { addresses }, headers: asViewer })).status).toBe(
      403,
    );

    const { body, status } = await api.call<IApiFoundPages>({ ...preview, body: { addresses } });

    expect(status).toBe(200);
    expect(body.linked_pages).toMatchObject([
      { address: 'https://cards.example.com', name: 'Example', status: 'degraded_performance' },
      { name: 'silent.example.com', status: null, refusal: null },
      { url: 'https://one.example.com', refusal: refusals.taken },
      { address: 'nonsense', url: null, refusal: refusals.unusable },
    ]);
    expect(body.linked_pages[1]?.problem).toContain('gives no state');
    expect(await listNames()).toHaveLength(1);
    const many = Array.from({ length: 31 }, (_, place) => `p${String(place)}.example.com`);
    for (const wrong of [many, [], 'one.example.com']) {
      const answer = await api.call({ ...preview, body: { addresses: wrong } });
      expect(answer.status).toBe(422);
    }
  });

  it('asks to be called again while another look-up is under way', async () => {
    guardedFetch.latencyMs = 300;
    const answers = await Promise.all([
      add({ url: 'one.example.com' }),
      add({ url: 'two.example.com' }),
    ]);
    const busy = answers.find(({ status }) => status === 429);

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 429]);
    expect(busy?.headers.get('Retry-After')).toBe('2');
  });
});
