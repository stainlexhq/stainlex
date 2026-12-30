import { ComponentStatus } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiComponent, IApiComponentGroup } from '../interfaces/i-api-component.js';
import { ApiCalls } from '../test-support/api-calls.spec-support.js';

/**
 * The keys and types of `Component` and `GroupComponent` in Statuspage's OpenAPI document, version 1.0.0
 * (https://developer.statuspage.io/, retrieved 2026-12-29). `components` is documented as a string with a list as its
 * example; the list is taken.
 */
const documentedComponent = {
  ...{ id: 'string', page_id: 'string', group_id: 'string', created_at: 'string' },
  ...{ updated_at: 'string', group: 'boolean', name: 'string', description: 'string' },
  ...{ position: 'number', status: 'string', showcase: 'boolean' },
  ...{ only_show_if_degraded: 'boolean', automation_email: 'null', start_date: 'string' },
};
const documentedGroup = {
  ...{ id: 'string', page_id: 'string', name: 'string', description: 'string' },
  ...{ components: 'list', position: 'string', created_at: 'string', updated_at: 'string' },
};

/** What the answer of every change says beside Statuspage's fields while the server publishes. */
const noProblem = { publishing_problem: null };

let api: ApiCalls;

beforeEach(async () => {
  api = await ApiCalls.open();
});

afterEach(async () => {
  await api.close();
});

function describeTypes(value: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).map(([key, one]: [string, unknown]) => {
      if (one === null) return [key, 'null'];
      return [key, Array.isArray(one) ? 'list' : typeof one];
    }),
  );
}

async function findId(name: string): Promise<string> {
  return (await api.screens.find(name)).id;
}

describe('the API for components (F50, task 1760)', () => {
  it('has every key of the recorded answers, with the same types', async () => {
    const paymentsId = await api.screens.findGroupId('Payments');
    const component = {
      ...{ name: 'Search', description: 'Finds things', status: 'degraded_performance' },
      ...{ group_id: paymentsId, showcase: false, only_show_if_degraded: true },
      start_date: '2025-06-01',
    };
    const made = await api.call<IApiComponent>({
      ...{ method: 'POST', path: '/components', body: { component } },
    });
    const group = await api.call<IApiComponentGroup>({
      ...{ method: 'POST', path: '/component-groups' },
      body: {
        description: 'What people see',
        component_group: { name: 'Front', components: [made.body.id] },
      },
    });

    expect([made.status, group.status]).toEqual([201, 201]);
    expect(describeTypes(made.body)).toEqual({
      ...documentedComponent,
      ...describeTypes(noProblem),
    });
    expect(made.body).toMatchObject({ ...component, page_id: 'page', group: false, position: 3 });
    expect(made.body.created_at).toBe('2026-01-01T00:00:00.000Z');
    expect(describeTypes(group.body)).toEqual({ ...documentedGroup, ...describeTypes(noProblem) });
    expect(group.body).toMatchObject({
      ...{ page_id: 'page', name: 'Front', description: 'What people see' },
      components: [made.body.id],
    });
    const read = await api.call({ path: `/components/${made.body.id}` });
    expect({ ...read.body, ...noProblem }).toEqual({
      ...{ ...made.body, group_id: group.body.id, position: 0 },
    });
    const readGroup = await api.call({ path: `/component-groups/${group.body.id}` });
    expect({ ...readGroup.body, ...noProblem }).toEqual(group.body);
  });

  it('lists the groups among the components, in the order of the page', async () => {
    const { status, body } = await api.call<IApiComponent[]>({ path: '/components' });

    expect(status).toBe(200);
    expect(body.map(({ name, group }) => (group ? `[${name}]` : name))).toEqual([
      ...['[Payments]', 'Payments API', 'Checkout page', 'Refunds'],
      ...['[For your team]', 'Dashboard', 'Reports', 'Webhooks', 'Sandbox'],
    ]);
    expect(describeTypes(body[0] ?? {})).toEqual({
      ...documentedComponent,
      ...{ group_id: 'null', description: 'null', start_date: 'null' },
    });
  });

  it('cuts a list into pages of 100 at most', async () => {
    const names = async (query: string): Promise<string[]> => {
      const { body } = await api.call<IApiComponentGroup[]>({ path: `/component-groups${query}` });
      return body.map(({ name }) => name);
    };
    expect(await names('')).toEqual(['Payments', 'For your team']);
    expect(await names('?per_page=1')).toEqual(['Payments']);
    expect(await names('?page=2&per_page=1')).toEqual(['For your team']);
    expect(await names('?page=9')).toEqual([]);

    for (let count = 0; count < 95; count += 1) {
      const name = `Part ${String(count)}`;
      await api.screens.content.components.create(api.screens.asMember('owner'), { name });
    }
    const all = await api.call<IApiComponent[]>({ path: '/components?per_page=500' });
    expect(all.body).toHaveLength(100);
    for (const query of ['page=0', 'page=-1', 'page=x', 'per_page=0', 'per_page=1.5']) {
      expect((await api.call({ path: `/components?${query}` })).status, query).toBe(400);
    }
  });

  it('changes what is sent and nothing else, and names the key in the change log', async () => {
    const id = await findId('Refunds');
    const before = (await api.call({ path: `/components/${id}` })).body;
    const status = ComponentStatus.partialOutage;
    const { status: code, body } = await api.call({
      ...{ method: 'PATCH', path: `/components/${id}.json`, body: { component: { status } } },
    });

    expect(code).toBe(200);
    expect(body).toEqual({ ...before, ...noProblem, status });
    const changes = await api.screens.access.server.store.reader.readAll({
      sql: 'SELECT actorKind, actorId, action FROM change WHERE targetId = ?1 ORDER BY rowid DESC LIMIT 1',
      values: [id],
    });
    expect(changes).toEqual([{ actorKind: 'token', actorId: 'script', action: 'change' }]);
  });

  it('does for PUT what it does for PATCH', async () => {
    const path = `/components/${await findId('Refunds')}`;
    const before = (await api.call({ path })).body;
    const body = { component: { status: 'partial_outage' } };
    const put = await api.call({ method: 'PUT', path, body });
    expect([put.status, put.body]).toEqual([
      200,
      { ...before, ...noProblem, status: 'partial_outage' },
    ]);

    const groupPath = `/component-groups/${await api.screens.findGroupId('Payments')}`;
    const group = (await api.call({ path: groupPath })).body;
    const named = await api.call({
      ...{ method: 'PUT', path: groupPath, body: { component_group: { name: 'Paying' } } },
    });
    expect([named.status, named.body]).toEqual([200, { ...group, ...noProblem, name: 'Paying' }]);
  });

  it('takes a component out of its group for the word null as for null', async () => {
    for (const [name, group_id] of [
      ['Refunds', 'null'],
      ['Reports', null],
    ] as const) {
      const path = `/components/${await findId(name)}`;
      const { body } = await api.call({ method: 'PATCH', path, body: { component: { group_id } } });
      expect(body.group_id).toBeNull();
    }
  });

  it('shows the worse status that an open incident claims', async () => {
    await api.screens.openIncident('Down', 'Webhooks', ComponentStatus.majorOutage);
    const { body } = await api.call({
      ...{ method: 'PATCH', path: `/components/${await findId('Webhooks')}` },
      body: { component: { status: 'operational' } },
    });
    expect(body.status).toBe('major_outage');
  });

  it('deletes a component without a word, and a group with its last state', async () => {
    const path = `/components/${await findId('Sandbox')}`;
    const deleted = await api.call({ method: 'DELETE', path });
    expect([deleted.status, deleted.body]).toEqual([204, null]);
    expect((await api.call({ path })).status).toBe(404);
    expect((await api.call({ method: 'DELETE', path })).status).toBe(404);

    const groupPath = `/component-groups/${await api.screens.findGroupId('Payments')}`;
    const group = (await api.call({ path: groupPath })).body;
    const gone = await api.call({ method: 'DELETE', path: groupPath });
    expect([gone.status, gone.body]).toEqual([200, { ...group, ...noProblem }]);
    expect((await api.call({ path: groupPath })).status).toBe(404);
    expect((await api.screens.find('Refunds')).groupId).toBeNull();
  });

  it('changes the texts and the components of a group, each by itself', async () => {
    const path = `/component-groups/${await api.screens.findGroupId('Payments')}`;
    const sandboxId = await findId('Sandbox');
    const before = (await api.call({ path })).body;
    const described = await api.call({
      ...{ method: 'PATCH', path, body: { description: 'Money', component_group: {} } },
    });
    expect(described.body).toEqual({ ...before, ...noProblem, description: 'Money' });
    const changed = await api.call({
      ...{ method: 'PATCH', path },
      body: { component_group: { name: 'Paying', components: [sandboxId] } },
    });
    expect(changed.body).toMatchObject({
      ...{ name: 'Paying', description: 'Money', components: [sandboxId] },
    });
  });

  it('says what is wrong with a body, and saves nothing', async () => {
    const path = `/components/${await findId('Refunds')}`;
    const names = await api.screens.listNames();
    const wrong: ReadonlyArray<readonly [string, string, object, RegExp]> = [
      ['POST', '/components', {}, /`component`/],
      ['POST', '/components', { component: ['x'] }, /`component`/],
      ['POST', '/components', { component: {} }, /name is empty/],
      ['POST', '/components', { component: { name: 7 } }, /`name`/],
      ['POST', '/components', { component: { name: 'x'.repeat(256) } }, /255/],
      ['POST', '/components', { component: { name: 'x', group_id: 'nowhere' } }, /group/],
      ['POST', '/component-groups', { component_group: { name: 'x' } }, /`components`/],
      ['PATCH', path, { component: { description: 'x'.repeat(1001) } }, /1,000/],
      ['PATCH', path, { component: { status: 'broken' } }, /`status`.*major_outage/],
      ['PATCH', path, { component: { showcase: 'yes' } }, /`showcase`/],
      ['PATCH', path, { component: { start_date: 'soon' } }, /start date/],
      ['PATCH', path, { component: { start_date: '0999-01-01' } }, /`start_date`.*2000 to 2100/],
      ['POST', '/component-groups', { component_group: { components: [7] } }, /`components`/],
      ['POST', '/component-groups', { component_group: { name: 'x', components: ['no'] } }, /comp/],
    ];
    for (const [method, target, body, message] of wrong) {
      const answer = await api.call({ method, path: target, body });
      expect(answer.status, JSON.stringify(body)).toBe(422);
      expect(answer.body).toEqual({ message: expect.stringMatching(message) as string });
    }
    expect(await api.screens.listNames()).toEqual(names);
  });
});
