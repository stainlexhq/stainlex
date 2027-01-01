import { ChangeActorKind, ComponentStatus, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  IApiIncident,
  IApiIncidentPreview,
  IApiIncidentUpdate,
} from '../interfaces/i-api-incident.js';
import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';

/**
 * The keys and types of `Incident` and `IncidentUpdate` in Statuspage's OpenAPI document, version 1.0.0
 * (https://developer.statuspage.io/, retrieved 2026-12-29), for an incident that is over. What we do not have is `null`,
 * where the document has a type. `started_at` is not in it; the public files have it.
 */
const documentedIncident = {
  ...{ id: 'string', components: 'list', created_at: 'string', impact: 'string' },
  ...{ impact_override: 'null', incident_updates: 'list', incident_impacts: 'list' },
  ...{ metadata: 'object', monitoring_at: 'string', name: 'string', page_id: 'string' },
  ...{ postmortem_body: 'null', postmortem_body_last_updated_at: 'null' },
  ...{ postmortem_ignored: 'boolean', postmortem_notified_subscribers: 'boolean' },
  ...{ postmortem_notified_twitter: 'boolean', postmortem_published_at: 'null' },
  ...{ resolved_at: 'string', scheduled_auto_completed: 'boolean' },
  ...{ scheduled_auto_in_progress: 'boolean', scheduled_for: 'null' },
  ...{ auto_transition_deliver_notifications_at_end: 'boolean' },
  ...{ auto_transition_deliver_notifications_at_start: 'boolean' },
  ...{ auto_transition_to_maintenance_state: 'boolean' },
  ...{ auto_transition_to_operational_state: 'boolean', scheduled_remind_prior: 'boolean' },
  ...{ scheduled_reminded_at: 'null', scheduled_until: 'null', shortlink: 'string' },
  ...{ status: 'string', updated_at: 'string', reminder_intervals: 'null', started_at: 'string' },
};
const documentedUpdate = {
  ...{ id: 'string', incident_id: 'string', affected_components: 'list', body: 'string' },
  ...{ created_at: 'string', custom_tweet: 'null', deliver_notifications: 'boolean' },
  ...{ display_at: 'string', status: 'string', tweet_id: 'null', twitter_updated_at: 'null' },
  ...{ updated_at: 'string', wants_twitter_update: 'boolean' },
};

const hourMs = 3_600_000;

/** What the answer of every change says beside Statuspage's fields while the server publishes. */
const noProblem = { publishing_problem: null };

/** What the answer of a call that changed an incident has besides, on a page that nobody can sign up for. */
const afterChange = { ...noProblem, people_told: null };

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

/** Makes a call with the object `incident`. */
function send(
  method: string,
  path: string,
  incident: object,
  headers: Record<string, string> = {},
): Promise<ITestAnswer<IApiIncident>> {
  return api.call<IApiIncident>({ method, path, body: { incident }, headers });
}

/** Sends a body as `curl -d` does. */
function sendForm(method: string, path: string, body: string): Promise<ITestAnswer<IApiIncident>> {
  return api.send<IApiIncident>(`/v1/pages/page${path}`, {
    method,
    body,
    headers: {
      ...{ Authorization: `OAuth ${api.key}` },
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
}

/** Plans a downtime for Refunds, from the second to the third hour. */
async function planDowntime(others: object = {}): Promise<IApiIncident> {
  const { status, body } = await send('POST', '/incidents', {
    ...{ name: 'Database upgrade', status: 'scheduled', body: 'Planned work.' },
    ...{ scheduled_for: '2026-01-01T02:00:00Z', scheduled_until: '2026-01-01T04:00:00+01:00' },
    component_ids: [await findId('Refunds')],
    ...others,
  });
  expect(status).toBe(201);
  return body;
}

function openIncident(others: object = {}): Promise<ITestAnswer<IApiIncident>> {
  return send('POST', '/incidents', { name: 'Down', body: 'We are looking.', ...others });
}

/** Everything a write would change. */
async function readContent(): Promise<unknown> {
  const { reader } = api.screens.access.server.store;
  const sql = `SELECT (SELECT revision FROM page) AS revision, (SELECT count(*) FROM incident) AS incidents,
    (SELECT count(*) FROM incidentUpdate) AS updates, (SELECT count(*) FROM change) AS changes`;
  return reader.readAll({ sql, values: [] });
}

async function listNames(path: string): Promise<string[]> {
  const { status, body } = await api.call<IApiIncident[]>({ path });
  expect(status).toBe(200);
  return body.map(({ name }) => name);
}

describe('the API for incidents and downtime (F50, task 1761)', () => {
  it('creates, updates and resolves with a recorded Statuspage script', async () => {
    const id = await findId('Refunds');
    const made = await sendForm(
      'POST',
      '/incidents.json',
      `incident[name]=Refunds+fail&incident[status]=investigating&incident[body]=We+are+looking.&incident[component_ids][]=${id}&incident[components][${id}]=major_outage&incident[deliver_notifications]=false`,
    );
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      ...{ name: 'Refunds fail', status: 'investigating', impact: 'critical', page_id: 'page' },
      shortlink: `https://status.example.com/incidents/${made.body.id}`,
      components: [{ id, name: 'Refunds', status: 'major_outage' }],
    });
    const path = `/incidents/${made.body.id}`;
    api.screens.access.clock.advance(hourMs);
    const watched = await send('PATCH', `${path}.json`, {
      ...{ name: 'Refunds fail', status: 'monitoring', body: 'A fix is in place.' },
      components: { [id]: 'degraded_performance' },
    });
    expect([watched.status, watched.body.monitoring_at]).toEqual([200, '2026-01-01T01:00:00.000Z']);
    api.screens.access.clock.advance(hourMs);
    const { status, body } = await send('PUT', path, {
      ...{ status: 'resolved', body: 'It works.', components: { [id]: 'operational' } },
    });

    expect(status).toBe(200);
    expect(describeTypes(body)).toEqual({ ...documentedIncident, ...describeTypes(afterChange) });
    expect(body).toMatchObject({ status: 'resolved', resolved_at: '2026-01-01T02:00:00.000Z' });
    expect(body.components).toMatchObject([{ id, status: 'operational' }]);
    expect(describeTypes(body.incident_updates[0] ?? {})).toEqual(documentedUpdate);
    expect(
      body.incident_updates.map((update) => [
        ...[update.status, update.body, update.deliver_notifications],
      ]),
    ).toEqual([
      ['resolved', 'It works.', true],
      ['monitoring', 'A fix is in place.', true],
      ['investigating', 'We are looking.', false],
    ]);
    expect(body.incident_updates[1]?.affected_components).toEqual([
      {
        ...{ code: id, name: 'Payments - Refunds' },
        ...{ old_status: 'major_outage', new_status: 'degraded_performance' },
      },
    ]);
    expect({ ...(await api.call({ path })).body, ...afterChange }).toEqual(body);
    const makers = await api.screens.access.server.store.reader.readAll({
      sql: 'SELECT DISTINCT actorKind, actorId FROM change WHERE targetId = ?1',
      values: [made.body.id],
    });
    expect(makers).toEqual([{ actorKind: 'token', actorId: 'script' }]);
  });

  it('schedules downtime with their field names', async () => {
    const id = await findId('Refunds');
    const downtime = await planDowntime({
      ...{ scheduled_auto_in_progress: true, scheduled_auto_completed: false },
      ...{ auto_transition_to_maintenance_state: true },
      ...{ auto_transition_to_operational_state: false, scheduled_remind_prior: true },
    });

    expect(downtime).toMatchObject({
      ...{ status: 'scheduled', impact: 'maintenance', scheduled_for: '2026-01-01T02:00:00.000Z' },
      ...{ scheduled_until: '2026-01-01T03:00:00.000Z', scheduled_auto_in_progress: true },
      ...{ scheduled_auto_completed: false, auto_transition_to_maintenance_state: true },
      ...{ auto_transition_to_operational_state: false, scheduled_remind_prior: true },
      ...{ components: [{ id, status: 'operational' }], resolved_at: null },
    });
    const path = `/incidents/${downtime.id}`;
    const started = await send('PATCH', path, {
      ...{ status: 'in_progress', component_ids: [id], components: { [id]: 'under_maintenance' } },
    });
    expect(started.body.components).toMatchObject([{ id, status: 'under_maintenance' }]);
    const finished = await send('PATCH', path, {
      ...{ status: 'completed', body: 'Done.', components: { [id]: 'operational' } },
    });
    expect([finished.status, finished.body.status]).toEqual([200, 'completed']);

    // Without a state, a planned time says that it is downtime; `scheduled_auto_transition` is another name for the start.
    const manual = await planDowntime({ status: undefined, scheduled_auto_transition: 'false' });
    expect(manual).toMatchObject({ status: 'scheduled', scheduled_auto_in_progress: false });
  });

  it('gives downtime without a text the same message as the screen, and a check its own', async () => {
    const usual =
      'We are doing planned work on Refunds, which may be unavailable during this time.';
    for (const body of [undefined, '', ' ']) {
      expect((await planDowntime({ body })).incident_updates).toMatchObject([{ body: usual }]);
    }
    const running = await planDowntime({ body: undefined, status: 'in_progress' });
    expect(running.incident_updates).toMatchObject([{ status: 'in_progress', body: usual }]);

    const checked = await send('PATCH', `/incidents/${running.id}`, { status: 'verifying' });
    expect(checked.status).toBe(200);
    expect(checked.body.incident_updates[0]).toMatchObject({
      status: 'verifying',
      body: 'The work is done, and we are checking it.',
    });
  });

  it('cancels and extends', async () => {
    const { id } = await planDowntime();
    const longer = await send('POST', `/incidents/${id}/extend`, {
      ...{ scheduled_until: '2026-01-01T05:00:00Z', body: 'It takes longer.' },
    });
    expect([longer.status, longer.body.scheduled_until]).toEqual([200, '2026-01-01T05:00:00.000Z']);
    expect(longer.body.incident_updates[0]?.body).toBe('It takes longer.');
    expect((await send('POST', `/incidents/${id}/extend`, {})).status).toBe(422);

    const headers = { 'Idempotency-Key': 'call-it-off' };
    const cancel = { method: 'POST', path: `/incidents/${id}/cancel`, headers };
    const cancelled = await api.call(cancel);
    expect(cancelled.status).toBe(200);
    // The usual sentence, as for the button of the admin and a command without it, and not twice.
    expect(cancelled.body).toMatchObject({
      ...{ status: 'completed' },
      incident_updates: [{ body: 'This maintenance was cancelled.' }, {}, {}],
    });
    expect(await api.call(cancel)).toMatchObject({ status: 200, body: cancelled.body });
    expect((await api.call({ ...cancel, headers: {} })).status).toBe(422);

    const incident = (await openIncident()).body;
    for (const deed of ['cancel', 'extend']) {
      const body = { incident: { scheduled_until: '2026-01-01T05:00:00Z' } };
      const path = `/incidents/${incident.id}/${deed}`;
      expect(await api.call({ method: 'POST', path, body })).toMatchObject({
        ...{ status: 422, body: { message: expect.stringMatching(/planned downtime/) as string } },
      });
    }
  });

  it('previews an incident and writes nothing', async () => {
    const id = await findId('Refunds');
    const before = await readContent();
    const incident = {
      ...{ name: 'Refunds fail', body: 'We are **looking**.' },
      components: { [id]: 'major_outage' },
    };
    const readKey = await api.makeKey({ id: 'viewer', scope: 'read' });
    const { status, body } = await api.call<IApiIncidentPreview>({
      ...{ method: 'POST', path: '/incidents/preview', body: { incident } },
      headers: { Authorization: `OAuth ${readKey}` },
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      ...{ id: null, shortlink: null, status: 'investigating', impact: 'critical' },
      incident_updates: [{ id: null, incident_id: null, body: 'We are **looking**.' }],
    });
    const form = await api.screens.openScreen('/incidents/new');
    const screen = await api.screens.submit(form, 'name="action" value="report"', {
      ...{ name: incident.name, message: incident.body, isPreview: 'yes' },
      [`part-${id}`]: 'major_outage',
    });
    const withoutNow = (html: string): string => html.replace(/ data-now="[^"]*"/, '');
    expect(withoutNow(await screen.text())).toContain(withoutNow(body.html));

    for (const wrong of [{ name: '' }, { components: { nowhere: 'major_outage' } }]) {
      const refused = { method: 'POST', path: '/incidents/preview' };
      const answer = await api.call({ ...refused, body: { incident: { ...incident, ...wrong } } });
      expect(answer.status).toBe(422);
    }
    expect(await readContent()).toEqual(before);
  });

  it('shows a cancelled one as completed', async () => {
    const { id } = await planDowntime();
    await api.call({ method: 'POST', path: `/incidents/${id}/cancel` });

    const { body } = await api.call<IApiIncident>({ path: `/incidents/${id}` });
    expect(body.status).toBe('completed');
    expect(body.incident_updates.map(({ status }) => status)).toEqual(['completed', 'scheduled']);
    expect(body.incident_updates[0]?.body).toMatch(/cancelled/i);
    expect(await listNames('/incidents?q=COMPLETED')).toEqual(['Database upgrade']);
    expect(await listNames('/incidents/scheduled')).toEqual(['Database upgrade']);
    expect(await listNames('/incidents/upcoming')).toEqual([]);
  });

  it('answers the five lists with the newest start first, and never with a draft', async () => {
    await openIncident({ name: 'Old', started_at: '2025-12-30T00:00:00Z' });
    await openIncident({ name: 'New', body: 'The Cache is full.' });
    const past = { backfilled: true, backfill_date: '2025-12-31' };
    await openIncident({ name: 'Past', ...past });
    await planDowntime({ name: 'Running', status: 'in_progress' });
    await planDowntime({ name: 'Later', scheduled_until: '2026-01-02T00:00:00Z' });
    const monitor = api.screens.asMember('x');
    const actor = { kind: ChangeActorKind.monitor, id: null };
    const asMonitor = { ...monitor, change: { ...monitor.change, actor } };
    await api.screens.content.incidents.open(asMonitor, {
      ...{ state: IncidentState.draft, name: 'Draft', message: '' },
    });

    expect(await listNames('/incidents')).toHaveLength(5);
    expect((await listNames('/incidents')).slice(2)).toEqual(['New', 'Past', 'Old']);
    expect(await listNames('/incidents?limit=1&page=4')).toEqual(['Past']);
    expect(await listNames('/incidents?q=cache')).toEqual(['New']);
    expect(await listNames('/incidents?q=running')).toEqual(['Running']);
    expect(await listNames('/incidents/unresolved')).toEqual(['New', 'Old']);
    expect(await listNames('/incidents/unresolved?per_page=1&page=2')).toEqual(['Old']);
    expect((await listNames('/incidents/scheduled.json')).toSorted()).toEqual(['Later', 'Running']);
    expect(await listNames('/incidents/upcoming')).toEqual(['Later']);
    expect(await listNames('/incidents/active_maintenance')).toEqual(['Running']);
  });

  it('records a past incident, whose components count in uptime when it says how long it was', async () => {
    const id = await findId('Refunds');
    const past = { backfilled: true, components: { [id]: 'major_outage' } };
    const { body } = await openIncident({
      ...past,
      ...{ backfill_date: '2025-12-30T10:00:00Z', resolved_at: '2025-12-30T11:00:00Z' },
    });

    expect(body).toMatchObject({
      ...{ status: 'resolved', started_at: '2025-12-30T10:00:00.000Z', impact: 'critical' },
      ...{ resolved_at: '2025-12-30T11:00:00.000Z', components: [{ status: 'operational' }] },
      incident_updates: [{ deliver_notifications: false }],
    });
    const spans = await api.screens.access.server.store.reader.readAll({
      sql: `SELECT endedAt - startedAt AS lengthMs FROM componentStatusSpan
        WHERE componentId = ?1 AND status = 'major_outage'`,
      values: [id],
    });
    expect(spans).toEqual([{ lengthMs: hourMs }]);
    // A day alone begins at midnight in the page's zone.
    const day = await openIncident({ backfilled: true, backfill_date: '2025-07-01' });
    expect(day.body.started_at).toBe('2025-06-30T23:00:00.000Z');
    expect((await openIncident({ backfilled: true })).status).toBe(422);
  });

  it('names components without a word on their status, and leaves the others as they are', async () => {
    const [refunds, sandbox] = [await findId('Refunds'), await findId('Sandbox')];
    const { body } = await openIncident({ components: { [refunds]: 'major_outage' } });
    const path = `/incidents/${body.id}`;
    const headers = { 'Idempotency-Key': 'more' };
    const change = { component_ids: [refunds, sandbox], body: 'Sandbox too.' };

    const changed = await send('PATCH', path, change, headers);

    const expected = [
      { id: refunds, status: 'major_outage' },
      { id: sandbox, status: 'operational' },
    ];
    expect(changed.body.components).toMatchObject(expected);
    expect(await send('PATCH', path, change, headers)).toMatchObject({
      ...{ status: 200, body: changed.body },
    });
  });

  it('says a fixed sentence for a state that is sent without a text, once', async () => {
    const id = await findId('Refunds');
    const made = await send('POST', '/incidents', { name: 'Down', status: 'investigating' });
    const path = `/incidents/${made.body.id}`;
    for (const status of ['identified', 'monitoring']) {
      expect((await send('PATCH', path, { name: 'Down', status })).status).toBe(200);
    }
    // The same state again says nothing new, unless there is something new about a component.
    await send('PATCH', path, { name: 'Still down', status: 'monitoring' });
    await send('PATCH', path, { status: 'monitoring', components: { [id]: 'partial_outage' } });
    const headers = { 'Idempotency-Key': 'over' };
    const resolved = await send('PATCH', path, { status: 'resolved' }, headers);

    expect(resolved.status).toBe(200);
    expect(resolved.body.incident_updates.map(({ body }) => body)).toEqual([
      'This is resolved.',
      'It is fixed, and we are watching it.',
      'It is fixed, and we are watching it.',
      'We know what is wrong.',
      'We are looking into this.',
    ]);
    expect(await send('PATCH', path, { status: 'resolved' }, headers)).toMatchObject({
      ...{ status: 200, body: resolved.body },
    });
  });

  it('keeps the metadata of either kind and gives it back, and refuses too much of it', async () => {
    const metadata = { jira: { issue_id: 'OPS-7', labels: ['a', { deep: 1 }] } };
    const incident = (await openIncident({ metadata })).body;
    const downtime = await planDowntime({ metadata });
    expect([incident.metadata, downtime.metadata]).toEqual([metadata, metadata]);
    for (const { id } of [incident, downtime]) {
      const path = `/incidents/${id}`;
      expect((await send('PATCH', path, { name: 'Other' })).body.metadata).toEqual(metadata);
      const other = { pager: { id: '7' } };
      const changed = (await send('PATCH', path, { metadata: other })).body;
      expect(changed.metadata).toEqual(other);
      expect(changed.incident_updates).toHaveLength(1);
      expect((await send('PATCH', path, { metadata: {} })).body.metadata).toEqual({});
    }
    const path = `/incidents/${incident.id}`;
    const wrong: ReadonlyArray<readonly [unknown, RegExp]> = [
      ['text', /`metadata`.*object/],
      [{ jira: 'OPS-7' }, /`metadata`.*object/],
      [{ a: { b: { c: { d: { e: {} } } } } }, /`metadata`.*levels/],
      [{ a: { b: 'x'.repeat(10_000) } }, /`metadata`.*10,000/],
    ];
    for (const [sent, message] of wrong) {
      expect(await send('PATCH', path, { metadata: sent })).toMatchObject({
        ...{ status: 422, body: { message: expect.stringMatching(message) as string } },
      });
    }
    expect((await api.call({ path })).body).toMatchObject({ metadata: {} });
  });

  it('takes a resolved incident without a time as one that is over now', async () => {
    const id = await findId('Refunds');
    const body = {
      ...{ name: 'It was down', status: 'resolved', body: 'Over.' },
      components: { [id]: 'major_outage' },
    };
    const headers = { 'Idempotency-Key': 'noted' };
    const made = await send('POST', '/incidents', body, headers);
    api.screens.access.clock.advance(hourMs);

    expect(made).toMatchObject({
      status: 201,
      body: {
        ...{ status: 'resolved', started_at: '2026-01-01T00:00:00.000Z' },
        ...{ resolved_at: '2026-01-01T00:00:00.000Z', components: [{ status: 'operational' }] },
        incident_updates: [{ body: 'Over.', deliver_notifications: false }],
      },
    });
    const spans = await api.screens.access.server.store.reader.readAll({
      sql: "SELECT id FROM componentStatusSpan WHERE componentId = ?1 AND status = 'major_outage'",
      values: [id],
    });
    expect(spans).toEqual([]);
    expect(await send('POST', '/incidents', body, headers)).toMatchObject({
      ...{ status: 201, body: made.body },
    });
  });

  it('answers a repeated change of a downtime as the first time, whatever came between', async () => {
    const [refunds, sandbox] = [await findId('Refunds'), await findId('Sandbox')];
    const { id } = await planDowntime({ component_ids: [refunds, sandbox] });
    const path = `/incidents/${id}`;
    const headers = { 'Idempotency-Key': 'once' };
    const change = { name: 'Longer', components: { [sandbox]: 'operational' } };
    expect((await send('PATCH', path, change, headers)).status).toBe(200);
    await send('PATCH', path, { component_ids: [refunds] });

    const repeated = await send('PATCH', path, change, headers);

    expect(repeated).toMatchObject({ status: 200, body: { components: [{ id: refunds }] } });
    expect((await send('PATCH', path, change)).status).toBe(422);
  });

  it('writes a name and an update together, or neither', async () => {
    const { body } = await openIncident();
    const path = `/incidents/${body.id}`;
    const refused = await send('PATCH', path, { name: 'Renamed', status: 'completed' });
    expect(refused).toMatchObject({
      ...{ status: 422, body: { message: expect.stringMatching(/cannot become/) as string } },
    });
    expect({ ...(await api.call({ path })).body, ...afterChange }).toEqual(body);

    const fields = { name: 'Renamed', impact_override: 'minor', status: 'investigating' };
    const renamed = (await send('PATCH', path, fields)).body;
    expect(renamed).toMatchObject({ name: 'Renamed', impact: 'minor', impact_override: 'minor' });
    expect(renamed.incident_updates).toHaveLength(1);
    const cleared = (await send('PATCH', path, { impact_override: null })).body;
    expect(cleared).toMatchObject({ impact: 'none', impact_override: null });
  });

  it('corrects an update, and says when there is none', async () => {
    const { body } = await openIncident();
    const updateId = body.incident_updates[0]?.id ?? '';
    const path = `/incidents/${body.id}/incident_updates/${updateId}`;
    api.screens.access.clock.advance(hourMs);
    for (const method of ['PATCH', 'PUT']) {
      const incident_update = {
        ...{
          body: `By ${method}`,
          display_at: '2026-01-01T00:30:00Z',
          deliver_notifications: false,
        },
      };
      const answer = await api.call<IApiIncidentUpdate>({
        ...{ method, path, body: { incident_update } },
      });
      expect(answer.status).toBe(200);
      expect(answer.body).toMatchObject({
        ...{ id: updateId, incident_id: body.id, body: `By ${method}` },
        ...{ display_at: '2026-01-01T00:30:00.000Z', deliver_notifications: false },
        updated_at: '2026-01-01T01:00:00.000Z',
      });
    }
    const missing = { method: 'PATCH', path: `/incidents/${body.id}/incident_updates/nothing` };
    expect((await api.call({ ...missing, body: { incident_update: {} } })).status).toBe(404);
  });

  it('deletes an incident with its last state, and says the same when asked again', async () => {
    const made = await openIncident();
    const { body } = await api.call<IApiIncident>({ path: `/incidents/${made.body.id}` });
    const headers = { 'Idempotency-Key': 'away' };
    const call = { method: 'DELETE', path: `/incidents/${body.id}`, headers };

    expect(await api.call(call)).toMatchObject({ status: 200, body });
    const { id, name, status, page_id } = body;
    expect((await api.call(call)).body).toEqual({ id, name, status, page_id, ...noProblem });
    expect((await api.call({ ...call, headers: {} })).status).toBe(404);
    expect((await api.call({ path: `/incidents/${body.id}` })).status).toBe(404);
  });

  it('says what is wrong with a body, and saves nothing', async () => {
    const [refunds, sandbox] = [await findId('Refunds'), await findId('Sandbox')];
    const downtime = `/incidents/${(await planDowntime()).id}`;
    const incident = `/incidents/${(await openIncident()).body.id}`;
    const before = await readContent();
    const window = { scheduled_until: '2026-01-02T00:00:00Z' };
    const wrong: ReadonlyArray<readonly [string, string, object, RegExp]> = [
      ['POST', '/incidents', { body: 'x' }, /name is empty/],
      ['PATCH', incident, { components: { [refunds]: 'major_outage' } }, /no text/],
      ['POST', '/incidents', { name: 'x', backfilled: true }, /the time it started/],
      ['POST', '/incidents', { name: 'x', body: 'x', status: 'open' }, /`status`.*monitoring/],
      ['POST', '/incidents', { name: 'x', body: 'x', components: { [refunds]: 'no' } }, /one of/],
      ['POST', '/incidents', { name: 'x', body: 'x', component_ids: ['no'] }, /component/],
      ['POST', '/incidents', { name: 'x', body: 'x', ...window }, /both `scheduled_for`/],
      ['POST', '/incidents', { name: 'x', status: 'verifying', body: 'x' }, /both `scheduled_for`/],
      ['PATCH', downtime, { scheduled_for: '2026-01-01 02:00' }, /`scheduled_for`.*offset/],
      ['PATCH', downtime, { scheduled_for: '2026-02-30T02:00:00Z' }, /`scheduled_for`/],
      ['PATCH', downtime, { scheduled_until: '2025-01-01T02:00:00Z' }, /ends before/],
      ['PATCH', downtime, { status: 'resolved' }, /cannot become/],
      ['PATCH', downtime, { components: { [refunds]: 'major_outage' } }, /under_maintenance/],
      ['PATCH', downtime, { components: { [sandbox]: 'operational' } }, /`component_ids`/],
      ['PATCH', incident, { status: 'completed', body: 'x' }, /cannot become/],
      ['PATCH', incident, { impact_override: 'huge' }, /`impact_override`/],
    ];
    for (const [method, path, body, message] of wrong) {
      const answer = await send(method, path, body);
      expect(answer.body, JSON.stringify(body)).toEqual({
        message: expect.stringMatching(message) as string,
      });
      expect(answer.status).toBe(422);
    }
    expect(await readContent()).toEqual(before);
    expect((await api.screens.find('Refunds')).shownStatus).toBe(ComponentStatus.operational);
  });
});

describe('the times that the API for incidents takes (F50, task 1761)', () => {
  it('refuses a time no page can be drawn with, and says which key it is in', async () => {
    const downtime = `/incidents/${(await planDowntime()).id}`;
    const { body: opened } = await openIncident();
    const incident = `/incidents/${opened.id}`;
    const before = await readContent();
    const goEmptyTime = '0001-01-01T00:00:00Z';
    const window = { scheduled_for: goEmptyTime, scheduled_until: '2026-01-02T00:00:00Z' };
    const past = { name: 'x', body: 'x', backfilled: true };
    const wrong: ReadonlyArray<readonly [string, string, object, string]> = [
      ['POST', '/incidents', { name: 'x', body: 'x', started_at: goEmptyTime }, 'started_at'],
      ['POST', '/incidents', { ...past, backfill_date: '0999-01-01' }, 'backfill_date'],
      ['POST', '/incidents', { ...past, backfill_date: '1970-01-01' }, 'backfill_date'],
      ['POST', '/incidents', { name: 'x', body: 'x', ...window }, 'scheduled_for'],
      ['PATCH', downtime, { scheduled_until: '9999-12-31T23:59:59Z' }, 'scheduled_until'],
      [
        'POST',
        `${downtime}/extend`,
        { scheduled_until: '2101-01-01T00:00:00Z' },
        'scheduled_until',
      ],
      ['PATCH', incident, { started_at: '1999-12-31T23:59:59Z' }, 'started_at'],
    ];
    for (const [method, path, body, key] of wrong) {
      const answer = await send(method, path, body);
      expect(answer.status, JSON.stringify(body)).toBe(422);
      expect(answer.body).toEqual({
        message: expect.stringMatching(new RegExp(`\`${key}\`.*2000 to 2100`)) as string,
      });
    }
    const path = `${incident}/incident_updates/${opened.incident_updates[0]?.id ?? ''}`;
    const incident_update = { display_at: goEmptyTime };
    expect(await api.call({ method: 'PATCH', path, body: { incident_update } })).toMatchObject({
      ...{ status: 422, body: { message: expect.stringMatching(/`display_at`/) as string } },
    });
    expect(await readContent()).toEqual(before);
  });

  it('takes a postmortem back as Statuspage does, once and for a repeated call', async () => {
    const { body } = await openIncident({ status: 'resolved' });
    const { postmortems } = api.screens.content;
    await postmortems.publish(api.screens.asMember('owner'), body.id, 'Too much was said.');
    const call = {
      ...{ method: 'DELETE', path: `/incidents/${body.id}/postmortem` },
      headers: { 'Idempotency-Key': 'too much' },
    };
    const answer = await api.call(call);
    expect([answer.status, answer.body]).toEqual([204, null]);
    expect(await postmortems.read('page', body.id)).toBeNull();
    expect((await api.call(call)).status).toBe(204);
    expect((await api.call({ ...call, headers: {} })).status).toBe(404);
    const nowhere = { method: 'DELETE', path: '/incidents/nowhere00000/postmortem' };
    expect((await api.call(nowhere)).status).toBe(404);
  });
});
