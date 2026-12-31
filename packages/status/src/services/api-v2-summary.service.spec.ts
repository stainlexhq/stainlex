import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IApiV2Content } from '../interfaces/i-api-v2-content.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { readApiV2Files, readApiV2Texts } from '../test-support/api-v2-files.spec-support.js';
import {
  createDowntimeModel,
  createGoodDayModel,
  createIncidentModel,
} from '../test-support/front-page-models.spec-support.js';
import {
  claim,
  createComponent,
  createDowntime,
  createEvent,
  createUpdate,
} from '../test-support/site-model-parts.spec-support.js';

const { operational, partialOutage } = ComponentStatus;

/** The keys after `page` of each file (raw 15 §9.1). */
const topLevelKeys: Record<string, string[]> = {
  summary: ['components', 'incidents', 'scheduled_maintenances', 'status'],
  status: ['status'],
  components: ['components'],
  incidents: ['incidents'],
  'incidents/unresolved': ['incidents'],
  'scheduled-maintenances': ['scheduled_maintenances'],
  'scheduled-maintenances/upcoming': ['scheduled_maintenances'],
  'scheduled-maintenances/active': ['scheduled_maintenances'],
  'incidents/open': ['incident'],
  'components/payments': ['component'],
};

// The keys and types of raw 15 §9.2, in its order.
const pageShape = {
  ...{ id: 'string', name: 'string', url: 'string', time_zone: 'string', updated_at: 'string' },
};
const statusShape = { indicator: 'string', description: 'string' };
const componentShape = {
  ...{ id: 'string', name: 'string', status: 'string', created_at: 'string', updated_at: 'string' },
  ...{ position: 'number', description: 'string or null', showcase: 'boolean' },
  ...{ start_date: 'string or null', group_id: 'string or null', page_id: 'string' },
  ...{ group: 'boolean', only_show_if_degraded: 'boolean' },
};
const eventShape = {
  ...{ id: 'string', name: 'string', status: 'string', created_at: 'string', updated_at: 'string' },
  ...{ monitoring_at: 'string or null', resolved_at: 'string or null', impact: 'string' },
  ...{ shortlink: 'string', started_at: 'string', page_id: 'string' },
  ...{ incident_updates: 'array', components: 'array' },
};
const incidentShape = { ...eventShape, reminder_intervals: 'null' };
const maintenanceShape = { ...eventShape, scheduled_for: 'string', scheduled_until: 'string' };
const affectedShape = {
  ...{ code: 'string', name: 'string', old_status: 'string', new_status: 'string' },
};
// The one exception: Statuspage has a value for `deliver_notifications`, and we have none.
const updateShape = {
  ...{ id: 'string', status: 'string', body: 'string', incident_id: 'string' },
  ...{ created_at: 'string', updated_at: 'string', display_at: 'string' },
  ...{ affected_components: 'array or null', deliver_notifications: 'null' },
  ...{ custom_tweet: 'null', tweet_id: 'null' },
};
const groupShape = { ...componentShape, components: 'array' };

/** Expects exactly the keys of a shape, in its order, each with one of its types. */
function expectShape(value: object, shape: Readonly<Record<string, string>>): void {
  expect(Object.keys(value)).toEqual(Object.keys(shape));
  for (const [key, one] of Object.entries(value) as Array<[string, object | null]>) {
    const otherType = Array.isArray(one) ? 'array' : typeof one;
    expect(shape[key]?.split(' or '), key).toContain(one === null ? 'null' : otherType);
  }
}

/** Expects the documented shape of everything in a file. */
function expectShapes(content: IApiV2Content): void {
  const { page, status, incident, component } = content;
  const incidents = [content.incidents ?? [], incident ?? []].flat();
  const maintenances = content.scheduled_maintenances ?? [];
  const events = [...incidents, ...maintenances];
  const updates = events.flatMap((event) => event.incident_updates);
  const components = [
    ...[content.components ?? [], component ?? []].flat(),
    ...events.flatMap((event) => event.components),
  ];
  expectShape(page, pageShape);
  if (status) expectShape(status, statusShape);
  for (const one of incidents) expectShape(one, incidentShape);
  for (const one of maintenances) expectShape(one, maintenanceShape);
  for (const one of components) expectShape(one, one.group ? groupShape : componentShape);
  for (const one of updates) {
    expectShape(one, updateShape);
    for (const affected of one.affected_components ?? []) expectShape(affected, affectedShape);
  }
}

/** @returns a model with an open incident whose newest update changed components, and running, planned and past downtime. */
function createFullModel(): ISiteModel {
  const downtime = createDowntimeModel();
  const [incident] = createIncidentModel().events;
  const [newest, ...older] = incident?.updates ?? [];
  if (incident === undefined || newest === undefined) throw new Error('The model has no incident.');
  const change = { oldStatus: operational, newStatus: partialOutage };
  const components = [
    { componentId: 'payments-api', name: 'Payments API', ...change },
    { componentId: 'gone', name: 'Old reports', ...change },
  ];
  const open: ISiteEvent = {
    ...incident,
    id: 'open',
    components: [...incident.components, claim('gone', 'Old reports', partialOutage)],
    updates: [{ ...newest, components }, ...older],
  };
  const alone = createComponent('status-api', 'Status API', { position: 3 });
  return {
    ...downtime,
    components: [...downtime.components, alone],
    events: [open, ...downtime.events],
  };
}

/** @returns the good day with other events. */
function withEvents(events: ISiteEvent[]): ISiteModel {
  return { ...createGoodDayModel(), events };
}

/** @returns the ids of a list. */
function listIds(entries: ReadonlyArray<{ id: string }> | undefined): string[] {
  return (entries ?? []).map(({ id }) => id);
}

describe('ApiV2SummaryService (F50, task 1766)', () => {
  it('has every key of the live files, with the same types', () => {
    const files = readApiV2Files(createFullModel());

    for (const [name, keys] of Object.entries(topLevelKeys)) {
      expect(Object.keys(files.get(name) ?? {}), name).toEqual(['page', ...keys]);
    }
    for (const content of files.values()) expectShapes(content);
    // The model has something of every shape.
    const summary = files.get('summary');
    expect(summary?.incidents?.[0]?.incident_updates[0]?.affected_components).toHaveLength(2);
    expect(summary?.components?.some(({ group }) => group)).toBe(true);
    expect(summary?.scheduled_maintenances).not.toEqual([]);
  });

  it('shows a cancelled maintenance as completed with a last update', () => {
    const { cancelled, scheduled } = PublicEventState;
    const window = ['2027-01-10T22:00Z', '2027-01-10T23:00Z'] as const;
    const updates = [
      createUpdate('u-2', cancelled, '2026-12-29T15:00Z', 'We will do it in February.'),
      createUpdate('u-1', scheduled, '2026-12-28T15:00Z', 'We are doing planned work.'),
    ];
    const model = withEvents([
      createDowntime('upgrade', 'Upgrade', window, { state: cancelled, updates }),
    ]);
    const files = readApiV2Files(model);

    const [maintenance] = files.get('scheduled-maintenances')?.scheduled_maintenances ?? [];
    expect(maintenance?.status).toBe('completed');
    expect(maintenance?.incident_updates.map(({ status, body }) => [status, body])).toEqual([
      ['completed', 'This maintenance was cancelled.\n\nWe will do it in February.'],
      ['scheduled', 'We are doing planned work.'],
    ]);
    expect(files.get('summary')?.scheduled_maintenances).toEqual([]);
    expect([...readApiV2Texts(model).values()].join('\n')).not.toContain('"cancelled"');
  });

  it.each([
    ['nothing', ' ', 'This maintenance was cancelled.'],
    ['the usual sentence', 'This maintenance was cancelled.', 'This maintenance was cancelled.'],
    [
      'the sentence and more',
      'This maintenance was cancelled. We will do it in February.',
      'This maintenance was cancelled. We will do it in February.',
    ],
  ])('says once that a maintenance was cancelled when its last update says %s', (_, text, body) => {
    const { cancelled } = PublicEventState;
    const window = ['2027-01-10T22:00Z', '2027-01-10T23:00Z'] as const;
    const updates = [createUpdate('u-1', cancelled, '2026-12-29T15:00Z', text)];
    const model = withEvents([
      createDowntime('upgrade', 'Upgrade', window, { state: cancelled, updates }),
    ]);

    const [maintenance] =
      readApiV2Files(model).get('scheduled-maintenances')?.scheduled_maintenances ?? [];
    expect(maintenance?.incident_updates.map((update) => update.body)).toEqual([body]);
  });

  it('gives null for what we do not have', () => {
    const files = readApiV2Files(createFullModel());

    const incident = files.get('incidents/open')?.incident;
    expect(incident).toMatchObject({
      ...{ monitoring_at: null, resolved_at: null, reminder_intervals: null },
    });
    expect(incident?.incident_updates[1]).toMatchObject({
      ...{ affected_components: null, deliver_notifications: null },
      ...{ custom_tweet: null, tweet_id: null },
    });
    expect(files.get('components/status-api')?.component).toMatchObject({
      ...{ description: null, start_date: null, group_id: null },
    });
  });

  it('gives an incident with its updates and components', () => {
    const incident = readApiV2Files(createFullModel()).get('incidents/open')?.incident;

    expect(incident).toMatchObject({
      ...{ name: 'Some card payments are failing', status: 'identified', impact: 'minor' },
      started_at: '2026-12-29T09:12:00.000-05:00',
      shortlink: 'https://status.larkmoor.example/incidents/open',
      page_id: 'larkmoorpage',
    });
    expect(incident?.incident_updates[0]).toMatchObject({
      incident_id: 'open',
      affected_components: [
        { code: 'payments-api', name: 'Payments - Payments API', old_status: operational },
        { code: 'gone', name: 'Old reports', new_status: partialOutage },
      ],
    });
    expect(incident?.incident_updates[1]).toMatchObject({
      created_at: '2026-12-29T09:26:00.000-05:00',
      updated_at: '2026-12-29T09:30:00.000-05:00',
    });
    // `gone` has left the page, so it has no component to show.
    expect(listIds(incident?.components)).toEqual(['payments-api', 'webhooks']);
  });

  it('puts a group before its components, with the worst of their statuses', () => {
    const listed = readApiV2Files(createFullModel()).get('components')?.components;

    expect(listIds(listed)).toEqual([
      ...['payments', 'payments-api', 'checkout', 'refunds'],
      ...['account', 'dashboard', 'reports', 'connections', 'webhooks', 'sandbox', 'status-api'],
    ]);
    expect(listed?.[0]).toMatchObject({
      ...{ group: true, status: 'under_maintenance', position: 0, showcase: false },
      components: ['payments-api', 'checkout', 'refunds'],
    });
    expect(listed?.[1]).toMatchObject({ group: false, group_id: 'payments', showcase: true });
  });

  it('says when a group was made and changed, and dates its file by its newest change', () => {
    const model = createFullModel();
    const [first, ...others] = model.groups;
    if (first === undefined) throw new Error('The model has no group.');
    const madeAt = { createdAtMs: 0, updatedAtMs: 60_000 };
    const readGroupFile = (componentUpdatedAtMs: number): IApiV2Content | undefined =>
      readApiV2Files({
        ...{ ...model, groups: [{ ...first, ...madeAt }, ...others] },
        components: model.components.map((one) => ({ ...one, updatedAtMs: componentUpdatedAtMs })),
      }).get('components/payments');

    expect(readGroupFile(0)).toMatchObject({
      page: { updated_at: '1969-12-31T19:01:00.000-05:00' },
      component: {
        created_at: '1969-12-31T19:00:00.000-05:00',
        updated_at: '1969-12-31T19:01:00.000-05:00',
      },
    });
    expect(readGroupFile(120_000)?.page.updated_at).toBe('1969-12-31T19:02:00.000-05:00');
  });

  it('sorts the events into the documented lists', () => {
    const { completed, monitoring, resolved, verifying } = PublicEventState;
    const window = ['2026-12-29T10:00Z', '2026-12-29T11:00Z'] as const;
    const past = Array.from({ length: 51 }, (_, index) =>
      createEvent(`past-${String(index)}`, 'Past', '2026-12-01T00:00Z', { state: resolved }),
    );
    const files = readApiV2Files(
      withEvents([
        createDowntime('planned', 'Planned', window),
        createDowntime('checked', 'Checked', window, { state: verifying }),
        createDowntime('done', 'Done', window, { state: completed }),
        ...past,
        createEvent('old', 'Still open', '2026-01-01T00:00Z', { state: monitoring }),
      ]),
    );
    const listMaintenances = (name: string): string[] =>
      listIds(files.get(name)?.scheduled_maintenances);

    expect(listIds(files.get('incidents')?.incidents)).toEqual(listIds(past.slice(0, 50)));
    expect(listIds(files.get('incidents/unresolved')?.incidents)).toEqual(['old']);
    expect(listIds(files.get('summary')?.incidents)).toEqual(['old']);
    expect(files.has('incidents/old')).toBe(true);
    expect(listMaintenances('scheduled-maintenances')).toEqual(['planned', 'checked', 'done']);
    expect(listMaintenances('scheduled-maintenances/upcoming')).toEqual(['planned']);
    expect(listMaintenances('scheduled-maintenances/active')).toEqual(['checked']);
    expect(listMaintenances('summary')).toEqual(['planned', 'checked']);
  });

  it('gives a resolved incident with a postmortem the state postmortem', () => {
    const { investigating, resolved } = PublicEventState;
    const postmortem = { text: 'Why it happened.', publishedAtMs: 1 };
    const files = readApiV2Files(
      withEvents([
        createEvent('over', 'Over', '2026-12-01T00:00Z', { state: resolved, postmortem }),
        createEvent('again', 'Again', '2026-12-01T00:00Z', { state: investigating, postmortem }),
      ]),
    );

    expect(files.get('incidents')?.incidents?.map(({ status }) => status)).toEqual([
      ...['postmortem', 'investigating'],
    ]);
    expect(listIds(files.get('incidents/unresolved')?.incidents)).toEqual(['again']);
  });

  it.each([
    [OverallStatus.allSystemsOperational, 'none'],
    [OverallStatus.minorServiceOutage, 'minor'],
    [OverallStatus.partialSystemOutage, 'major'],
    [OverallStatus.majorSystemOutage, 'critical'],
    [OverallStatus.serviceUnderMaintenance, 'maintenance'],
    // In a model from before 2026-12-30.
    [OverallStatus.systemUnderMaintenance, 'maintenance'],
  ])('gives %s the indicator %s', (overallStatus, indicator) => {
    const files = readApiV2Files({ ...createGoodDayModel(), overallStatus });

    expect(files.get('status')?.status).toEqual({ indicator, description: overallStatus });
    expect(files.get('summary')?.status).toEqual({ indicator, description: overallStatus });
  });

  it('gives the same bytes for the same model', () => {
    expect([...readApiV2Texts(createFullModel())]).toEqual([...readApiV2Texts(createFullModel())]);
  });

  // Else every change would write a file for each of 1,100 components (design part 3 §18).
  it('leaves the file of an incident or a component as it was when only others changed', () => {
    const before = createFullModel();
    const components = before.components.map((component) =>
      component.id === 'reports' ? { ...component, shownStatus: partialOutage } : component,
    );
    const textsBefore = readApiV2Texts(before);
    const textsAfter = readApiV2Texts({
      ...{ ...before, components },
      changedAtMs: before.changedAtMs + 60_000,
    });
    const changedNames = [...textsAfter]
      .filter(([name, text]) => !(name in topLevelKeys) && textsBefore.get(name) !== text)
      .map(([name]) => name);

    expect(changedNames.sort()).toEqual([
      ...['components/account', 'components/reports', 'incidents/slow-reports'],
    ]);
  });
});
