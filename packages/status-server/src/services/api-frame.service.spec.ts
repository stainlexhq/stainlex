import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';

const hourMs = 3_600_000;

let api: ApiCalls;

beforeEach(async () => {
  api = await ApiCalls.open();
});

afterEach(async () => {
  await api.close();
});

function toMake(name: string, key: string): Parameters<ApiCalls['call']>[0] {
  const headers = { 'Idempotency-Key': key };
  return { method: 'POST', path: '/components', body: { component: { name } }, headers };
}

async function countNamed(name: string): Promise<number> {
  return (await api.screens.listNames()).filter((one) => one === name).length;
}

async function readLastUse(): Promise<unknown> {
  const [row] = await api.screens.access.server.store.reader.readAll<Record<string, unknown>>({
    sql: "SELECT lastUsedAt FROM apiToken WHERE id = 'script'",
    values: [],
  });
  return row?.lastUsedAt;
}

describe('the frame of the API (F50, task 1760)', () => {
  it('takes both forms of the Authorization header', async () => {
    for (const scheme of ['OAuth', 'Bearer', 'bearer']) {
      const headers = { Authorization: `${scheme} ${api.key}` };
      expect((await api.call({ path: '/components', headers })).status, scheme).toBe(200);
    }
    for (const Authorization of [
      null,
      api.key,
      `Basic ${api.key}`,
      'OAuth',
      `OAuth ${api.key} x`,
    ]) {
      const answer = await api.call({ path: '/components', headers: { Authorization } });
      expect(answer.status, String(Authorization)).toBe(401);
    }
    expect(
      (await api.call({ path: `/components?api_key=${api.key}`, headers: { Authorization: null } }))
        .status,
    ).toBe(401);
  });

  it('gives one answer for a key that is unknown, over or ended', async () => {
    const expired = await api.makeKey({ id: 'expired', lifetimeMs: 0 });
    const ended = await api.makeKey({ id: 'ended', isRevoked: true });
    const answers = [];
    for (const key of [expired, ended, 'unknown']) {
      const headers = { Authorization: `OAuth ${key}` };
      const { status, body } = await api.call({ path: '/components', headers });
      answers.push(JSON.stringify([status, body]));
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/^\[401,\{"message":"Could not authenticate/);
  });

  it('opens no screen for a key, and no call for a session', async () => {
    const headers = { Authorization: `OAuth ${api.key}` };
    expect((await api.send('/components', { headers })).status).toBe(401);
    const cookie = await api.screens.access.signIn('owner');
    const answer = await api.call({
      path: '/components',
      headers: { Authorization: null, Cookie: cookie },
    });
    expect(answer.status).toBe(401);
  });

  it('gives the first result for a repeated Idempotency-Key', async () => {
    const first = await api.call(toMake('Search', 'deploy 42'));
    const again = await api.call(toMake('Search', 'deploy 42'));
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual(first.body);
    expect(await countNamed('Search')).toBe(1);

    const other = await api.call(toMake('Other', 'deploy 42'));
    expect([other.status, await countNamed('Other')]).toEqual([422, 0]);
    expect((await api.call(toMake('Other', 'x'.repeat(256)))).status).toBe(400);
  });

  it('gives one result for two calls with one Idempotency-Key at once, also on two servers', async () => {
    const second = await api.openSecondServer();
    const answers = await Promise.all([
      api.call(toMake('Search', 'once')),
      api.call(toMake('Search', 'once')),
      second.call(toMake('Search', 'once')),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([201, 201, 201]);
    expect(new Set(answers.map(({ body }) => body.id)).size).toBe(1);
    expect(await countNamed('Search')).toBe(1);
  });

  it('repeats a deletion with what it did the first time', async () => {
    const headers = { 'Idempotency-Key': 'delete-1' };
    const componentId = (await api.screens.find('Sandbox')).id;
    const component = { method: 'DELETE', path: `/components/${componentId}`, headers };
    expect((await api.call(component)).status).toBe(204);
    expect((await api.call(component)).status).toBe(204);

    const path = `/component-groups/${await api.screens.findGroupId('Payments')}`;
    const group = { method: 'DELETE', path, headers: { 'Idempotency-Key': 'delete-2' } };
    const first = await api.call(group);
    const again = await api.call(group);
    expect(again.status).toBe(200);
    const { id, page_id, name, description, components } = first.body;
    expect(again.body).toEqual({ id, page_id, name, description, components });
  });

  it('refuses a write with a read key', async () => {
    const headers = {
      Authorization: `OAuth ${await api.makeKey({ id: 'reader', scope: 'read' })}`,
    };
    expect((await api.call({ path: '/components', headers })).status).toBe(200);
    const { id } = await api.screens.find('Sandbox');
    for (const [method, path] of [
      ['POST', '/components'],
      ['PATCH', `/components/${id}`],
      ['DELETE', `/components/${id}`],
      ['POST', '/component-groups'],
      ['PATCH', '/component-groups/x'],
      ['DELETE', '/component-groups/x'],
    ] as const) {
      const answer = await api.call({ method, path, headers });
      expect([answer.status, Object.keys(answer.body)], method).toEqual([403, ['message']]);
    }
    expect(await countNamed('Sandbox')).toBe(1);
  });

  it('answers 429 after 60 calls in a minute', async () => {
    const statuses: number[] = [];
    for (let sent = 0; sent < 60; sent += 1) {
      statuses.push((await api.call({ path: '/component-groups' })).status);
    }
    const refused = await api.call({ path: '/component-groups' });
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('60');
    expect(Object.keys(refused.body)).toEqual(['message']);

    const headers = { Authorization: `OAuth ${await api.makeKey({ id: 'other' })}` };
    expect((await api.call({ path: '/component-groups', headers })).status).toBe(200);
    api.screens.access.clock.advance(60_000);
    expect((await api.call({ path: '/component-groups' })).status).toBe(200);
  });

  it('notes the last use of a key once an hour at most', async () => {
    const { clock } = api.screens.access;
    const firstUse = clock.now().getTime();
    expect(await readLastUse()).toBeNull();
    await api.call({ path: '/components' });
    clock.advance(hourMs - 1);
    await api.call({ path: '/components' });
    expect(await readLastUse()).toBe(firstUse);
    clock.advance(1);
    await api.call({ path: '/components' });
    expect(await readLastUse()).toBe(firstUse + hourMs);
  });

  it('answers in JSON for another page, another address and another method', async () => {
    const headers = { Authorization: `OAuth ${api.key}` };
    const elsewhere = await api.send('/v1/pages/other/components', { headers });
    const nowhere = await api.send('/v1/pages/page/nothing', { headers });
    const method = await api.send('/v1/pages/page/components', { headers, method: 'DELETE' });
    expect([elsewhere.status, nowhere.status, method.status]).toEqual([404, 404, 405]);
    for (const { headers: answered, body } of [elsewhere, nowhere, method]) {
      expect(answered.get('Content-Type')).toBe('application/json');
      expect(Object.keys(body)).toEqual(['message']);
    }
    expect((await api.send('/v1/pages/page/components.json', { headers })).status).toBe(200);
  });

  it('takes JSON only, and not too much of it', async () => {
    const post = (type: string, body: string): Promise<ITestAnswer> =>
      api.send('/v1/pages/page/components', {
        ...{ method: 'POST', body },
        headers: { Authorization: `OAuth ${api.key}`, 'Content-Type': type },
      });
    const json = JSON.stringify({ component: { name: 'Search' } });
    expect((await post('application/json; charset=utf-8', json)).status).toBe(201);
    const form = await post('application/x-www-form-urlencoded', 'component[name]=Form');
    expect([form.status, form.body.message]).toEqual([
      400,
      expect.stringContaining('Content-Type: application/json'),
    ]);
    expect((await post('application/json', '{"component"')).status).toBe(400);
    expect((await post('application/json', ' '.repeat(256 * 1024 + 1))).status).toBe(413);
  });
});
