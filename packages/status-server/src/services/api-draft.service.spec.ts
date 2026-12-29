import { ChangeActorKind, ComponentStatus, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiIncident } from '../interfaces/i-api-incident.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';

let api: ApiCalls;

beforeEach(async () => {
  api = await ApiCalls.open();
});

afterEach(async () => {
  await api.close();
});

/** Prepares a draft as the monitor does, or changes one. */
async function actAsMonitor(id: string | null, state: IncidentState): Promise<string> {
  const { incidents, components } = api.screens.content;
  const [component] = await components.list('page');
  const request = api.screens.asMember('x');
  const actor = { kind: ChangeActorKind.monitor, id: null };
  const asMonitor = { ...request, change: { ...request.change, actor } };
  if (id !== null) {
    await incidents.update(asMonitor, id, { state });
    return id;
  }
  const claimed = { id: component?.id ?? '', status: ComponentStatus.majorOutage };
  const opening = { state, name: 'Payments API fails', message: 'Checks fail.' };
  return (await incidents.open(asMonitor, { ...opening, components: [claimed] })).target.id;
}

function decide(
  id: string,
  deed: 'publish' | 'dismiss',
  incident?: object,
  headers: Record<string, string> = {},
): Promise<ITestAnswer<IApiIncident>> {
  const path = `/drafts/${id}/${deed}`;
  const body = incident === undefined ? undefined : { incident };
  return api.call<IApiIncident>({ method: 'POST', path, headers, ...(body && { body }) });
}

async function listDraftIds(): Promise<string[]> {
  const { body } = await api.call<IApiIncident[]>({ path: '/drafts' });
  return body.map(({ id }) => id);
}

describe('the API for drafts (F50, task 1761)', () => {
  it('lists a draft apart from the incidents, and publishes it as it is', async () => {
    const id = await actAsMonitor(null, IncidentState.draft);
    const { body: drafts } = await api.call<IApiIncident[]>({ path: '/drafts' });
    expect(drafts).toMatchObject([
      { id, status: 'draft', shortlink: null, incident_updates: [{ body: 'Checks fail.' }] },
    ]);
    for (const method of ['GET', 'DELETE']) {
      expect((await api.call({ method, path: `/incidents/${id}` })).status).toBe(404);
    }
    const headers = { 'Idempotency-Key': 'publish-it' };

    // The draft's own text wins over the fixed sentence of the state.
    const published = await decide(id, 'publish', { status: 'investigating' }, headers);

    expect(published.status).toBe(200);
    expect(published.body).toMatchObject({
      ...{ id, status: 'investigating', impact: 'critical' },
      incident_updates: [{ status: 'investigating', body: 'Checks fail.' }],
    });
    expect(await decide(id, 'publish', { status: 'investigating' }, headers)).toMatchObject({
      ...{ status: 200, body: published.body },
    });
    expect(await listDraftIds()).toEqual([]);
    expect(await decide(id, 'publish')).toMatchObject({
      ...{ status: 422, body: { message: expect.stringMatching(/published already/) as string } },
    });
    expect((await decide(id, 'dismiss')).status).toBe(422);
  });

  it('publishes with other words, also after all', async () => {
    const id = await actAsMonitor(null, IncidentState.draft);
    expect((await decide(id, 'dismiss')).body.status).toBe('dismissed');
    expect(await listDraftIds()).toEqual([]);

    const words = { name: 'Payments fail', body: 'We know why.', status: 'identified' };
    const { body } = await decide(id, 'publish', words);

    expect(body).toMatchObject({
      ...{ name: 'Payments fail', status: 'identified' },
      incident_updates: [{ body: 'We know why.' }],
    });
    const resolved = { name: 'Payments fail', status: 'resolved', body: 'Over.' };
    await api.call({ method: 'PATCH', path: `/incidents/${id}`, body: { incident: resolved } });
    const log = readWords(await api.screens.openScreen(`/incidents/${id}`));
    for (const deed of ['dismissed the draft.', 'published the draft.', 'resolved it.']) {
      expect(log).toContain(deed);
    }
  });

  it('does only what the table of moves allows a key', async () => {
    const id = await actAsMonitor(null, IncidentState.draft);
    const readKey = await api.makeKey({ id: 'reader', scope: 'read' });
    const headers = { Authorization: `OAuth ${readKey}` };
    expect((await decide(id, 'publish', undefined, headers)).status).toBe(403);
    await actAsMonitor(id, IncidentState.withdrawn);

    expect((await decide(id, 'publish')).status).toBe(422);
    expect((await decide(id, 'dismiss')).status).toBe(422);
    expect((await decide('nowhere', 'publish')).status).toBe(404);
    const incident = { name: 'Mine', body: 'x', status: 'draft' };
    const made = await api.call({ method: 'POST', path: '/incidents', body: { incident } });
    expect(made.status).toBe(422);
  });
});
