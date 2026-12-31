import { createHmac } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';

const hourMs = 3_600_000;

/** What the answer of every change says beside Statuspage's fields while the server publishes. */
const noProblem = { publishing_problem: null };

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

  it('says in the answer of every change that an old copy of the database publishes nothing', async () => {
    const made = await api.call(toMake('Search', 'first'));
    expect(made.body.publishing_problem).toBeNull();
    const { store } = api.screens.access.server;
    await store.outsideWrites.write([
      {
        sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, behindSince)
  SELECT id, 'p', 0, 1 FROM page WHERE true ON CONFLICT (pageId) DO UPDATE SET behindSince = 1`,
        values: [],
      },
    ]);
    const change = { method: 'PATCH', body: { component: { name: 'Find' } } };
    const path = `/components/${String(made.body.id)}`;
    const changed = await api.call({ ...change, path });
    expect([changed.status, changed.body.name]).toEqual([200, 'Find']);
    expect(changed.body.publishing_problem).toContain('stainlex status restore');
    expect((await api.call({ path })).body).not.toHaveProperty('publishing_problem');
    const deleted = await api.call({ method: 'DELETE', path });
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get('Publishing-Problem')).toContain('stainlex status restore');
  });

  it('names what keeps a change from the readers, and is quiet once nothing does', async () => {
    const { store } = api.screens.access.server;
    const askWhile = async (column: string, value: number | null): Promise<unknown> => {
      await store.outsideWrites.write([
        {
          sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, ${column})
  SELECT id, 'p', 0, ?1 FROM page WHERE true ON CONFLICT (pageId) DO UPDATE SET ${column} = ?1`,
          values: [value],
        },
      ]);
      const name = `Search ${column} ${String(value)}`;
      return (await api.call(toMake(name, name))).body.publishing_problem;
    };
    expect(await askWhile('failingSince', 1)).toContain('stainlex status doctor');
    // No key works while a restored page waits. Only a call that had begun before gets this far, and then it says so.
    await store.outsideWrites.write([{ sql: 'UPDATE publication SET restoredAt = 1', values: [] }]);
    expect((await api.call(toMake('Shut', 'shut'))).status).toBe(403);
    await store.outsideWrites.write([
      { sql: 'UPDATE publication SET restoredAt = NULL', values: [] },
    ]);
    expect(await askWhile('failingSince', null)).toBeNull();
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

  it('keeps nothing of an Idempotency-Key that can be read, as a script may take an address for one', async () => {
    expect((await api.call(toMake('Search', 'ada@example.com'))).status).toBe(201);

    const { reader } = api.screens.access.server.store;
    const log = await reader.readAll({ sql: 'SELECT * FROM change', values: [] });
    expect(JSON.stringify(log)).not.toContain('ada@example.com');
  });

  it('knows an Idempotency-Key again that 0.5.0 kept as it was sent', async () => {
    const first = await api.call(toMake('Search', 'deploy 41'));
    await api.screens.access.server.database.writeBatch([
      {
        sql: 'UPDATE change SET id = ?1 WHERE targetId = ?2',
        values: ['deploy 41', String(first.body.id)],
      },
    ]);

    const again = await api.call(toMake('Search', 'deploy 41'));

    expect(again.body).toEqual(first.body);
    expect(await countNamed('Search')).toBe(1);
  });

  it('gives an Idempotency-Key the id that 0.5.1 gives it', async () => {
    const { store } = api.screens.access.server;
    const page = await store.reader.readAll<{ suppressionKey: string }>({
      sql: 'SELECT suppressionKey FROM page',
      values: [],
    });
    await api.call(toMake('Search', 'deploy 41'));

    // Written out here, since a database of 0.5.1 has ids that were made this way.
    const id = createHmac('sha256', page[0]?.suppressionKey ?? '')
      .update('Idempotency-Key deploy 41')
      .digest('hex');
    expect(
      await store.reader.readAll({ sql: 'SELECT action FROM change WHERE id = ?1', values: [id] }),
    ).toEqual([{ action: 'create' }]);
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
    expect(again.body).toEqual({ id, page_id, name, description, components, ...noProblem });
  });

  it('says of a repeated create that what it made was deleted since', async () => {
    const headers = { 'Idempotency-Key': 'group-1' };
    const body = { component_group: { name: 'Front', components: [] } };
    const group = { method: 'POST', path: '/component-groups', body, headers };
    for (const call of [toMake('Search', 'part-1'), group]) {
      const made = await api.call(call);
      const path = `${call.path}/${String(made.body.id)}`;
      await api.call({ method: 'DELETE', path });
      const again = await api.call(call);
      expect([made.status, again.status]).toEqual([201, 404]);
      expect(again.body.message).toMatch(/was made and then deleted/);
    }
  });

  it('refuses a write with a read key', async () => {
    const headers = {
      Authorization: `OAuth ${await api.makeKey({ id: 'viewer', scope: 'read' })}`,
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

  it('reads a form with many names fast, and refuses one with more than a thousand', async () => {
    const sendNames = (count: number): Promise<ITestAnswer> => {
      const one = '&component[tags][]=x';
      return api.send('/v1/pages/page/components', {
        method: 'POST',
        body: `component[name]=Search${one.repeat(count)}`,
        headers: {
          ...{ Authorization: `OAuth ${api.key}` },
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    };

    expect((await sendNames(999)).status).toBe(201);
    for (const count of [1000, 12_000]) {
      const answer = await sendNames(count);
      expect(answer.status).toBe(400);
      expect(answer.body).toEqual({ message: expect.stringMatching(/1,000 names/) as string });
    }
  });

  it('takes the form that curl sends for the same as JSON', async () => {
    const send = (method: string, path: string, body: string): Promise<ITestAnswer> =>
      api.send(`/v1/pages/page${path}`, {
        ...{ method, body },
        headers: {
          Authorization: `OAuth ${api.key}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    const made = await send(
      'POST',
      '/components',
      'component[name]=Search+box&component%5Bstatus%5D=major_outage&component[showcase]=false',
    );
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      ...{ name: 'Search box', status: 'major_outage', showcase: false },
    });
    const { id } = await api.screens.find('Sandbox');
    const ids = [String(made.body.id), id];
    const list = ids.map((one) => `component_group[components][]=${one}`).join('&');
    const group = await send(
      'POST',
      '/component-groups',
      `description=Seen&component_group[name]=Front&${list}`,
    );
    expect(group.body).toMatchObject({ name: 'Front', description: 'Seen', components: ids });

    const path = `/components/${id}`;
    const wrong = [
      ...['component[__proto__][status]=x', '__proto__[component]=x', 'component[constructor]=x'],
      ...['component[a][b][c][d][e]=x', 'component[status', 'component[][status]=x', '=x'],
      ...['component=x&component[status]=x', 'component[a][]=x&component[a]=x'],
      JSON.stringify({ component: { status: 'major_outage' } }),
    ];
    for (const body of wrong) {
      const answer = await send('PATCH', path, body);
      expect([answer.status, Object.keys(answer.body)], body).toEqual([400, ['message']]);
    }
    expect((await send('PATCH', path, 'component[status]=broken')).status).toBe(422);
    expect((await send('PATCH', path, 'component[showcase]=yes')).status).toBe(422);
    expect((await send('PATCH', path, `a=${'x'.repeat(256 * 1024)}`)).status).toBe(413);
    expect((await api.screens.find('Sandbox')).ownStatus).toBe('operational');
  });

  it('takes no other kind of body, and not too much of it', async () => {
    const post = (type: string, body: string): Promise<ITestAnswer> =>
      api.send('/v1/pages/page/components', {
        ...{ method: 'POST', body },
        headers: { Authorization: `OAuth ${api.key}`, 'Content-Type': type },
      });
    const json = JSON.stringify({ component: { name: 'Search' } });
    expect((await post('application/json; charset=utf-8', json)).status).toBe(201);
    const plain = await post('text/plain', json);
    expect([plain.status, plain.body.message]).toEqual([
      400,
      expect.stringContaining('Content-Type: application/json'),
    ]);
    expect((await post('application/json', '{"component"')).status).toBe(400);
    expect((await post('application/json', ' '.repeat(256 * 1024 + 1))).status).toBe(413);
  });
});
