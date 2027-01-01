import type { ISiteWindow } from '../interfaces/i-site-window.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import {
  insertMarkedRows,
  type ITestRow,
  privateTextMark,
} from './private-strings.spec-support.js';

/** The instants of the full database, in milliseconds since 1970. */
export const fullDatabaseTimes = {
  madeAt: Date.UTC(2026, 8, 1, 9),
  outageAt: Date.UTC(2026, 11, 29, 14, 12),
  updateAt: Date.UTC(2026, 11, 29, 14, 41),
  pastAt: Date.UTC(2026, 11, 22, 10, 5),
  pastEndAt: Date.UTC(2026, 11, 22, 11, 40),
  plannedAt: Date.UTC(2027, 0, 10, 22),
  plannedEndAt: Date.UTC(2027, 0, 10, 23),
};
const { madeAt, outageAt, updateAt, pastAt, pastEndAt, plannedAt, plannedEndAt } =
  fullDatabaseTimes;

/** The page of the full database. */
export const fullDatabasePageId = 'larkmoorpage';

/** The 90 days up to the day of the full database's outage, in the page's time zone. */
export const fullDatabaseWindow: ISiteWindow = {
  firstDay: '2026-10-01',
  lastDay: '2026-12-29',
  startMs: Date.UTC(2026, 9, 1),
};

const pageId = fullDatabasePageId;
const memberId = `${privateTextMark}MemberId`;
const draftId = `${privateTextMark}DraftId`;
const archivedId = `${privateTextMark}ArchivedId`;
const subscriberId = `${privateTextMark}SubscriberId`;
const noticeId = `${privateTextMark}NoticeId`;

/** What the page says that a component's own columns do not. */
const settings = {
  headline: 'Larkmoor status',
  description: 'How our services are doing.',
  links: [
    { label: 'Help', url: 'https://help.example.com', note: `${privateTextMark}LinkNote` },
    { label: 'Mail us', url: 'mailto:help@example.com' },
  ],
  theme: 'auto',
  accentColour: '#0c7552',
  logoKey: 'assets/logo1.png',
  darkLogoKey: 'assets/logo2.png',
  isNameInLogo: true,
  isPoweredByHidden: true,
  faviconKey: 'assets/icon1.ico',
  isHiddenFromSearch: true,
  customCss: ':root { --status-radius: 2px; }',
  customHeaderHtml: '<header>Larkmoor</header>',
  customFooterHtml: '<footer>Bye</footer>',
  linkedPagesTitle: 'Our suppliers',
  reminderHours: `${privateTextMark}ReminderHours`,
};

/** A component on the page; its private columns are left out. */
function component(id: string, values: ITestRow['values']): ITestRow {
  return {
    table: 'component',
    values: {
      ...{ id, pageId, groupId: null, name: id, description: null, position: 1, startDate: null },
      ...{ createdAt: madeAt, updatedAt: madeAt, ownStatus: 'operational', isUptimeShown: 1 },
      ...{ isShownOnlyWhenDegraded: 0, archivedAt: null },
      ...values,
    },
  };
}

/** A time a component showed a status. */
function span(
  componentId: string,
  status: string,
  startedAt: number,
  endedAt: number | null,
): ITestRow {
  return { table: 'componentStatusSpan', values: { componentId, status, startedAt, endedAt } };
}

/** A public incident or downtime; its private columns are left out. */
function publicEvent(id: string, values: ITestRow['values']): ITestRow {
  return {
    table: 'incident',
    values: {
      ...{ id, pageId, kind: 'incident', state: 'resolved', name: id, impact: 'minor' },
      ...{ impactOverride: null, origin: 'person', startedAt: pastAt, createdAt: pastAt },
      ...{ updatedAt: pastEndAt, publishedAt: pastAt, monitoringAt: null, resolvedAt: pastEndAt },
      ...{ scheduledFor: null, scheduledUntil: null, postmortemPublishedAt: null },
      ...values,
    },
  };
}

/** A public update; its private columns are left out. */
function publicUpdate(id: string, incidentId: string, values: ITestRow['values']): ITestRow {
  return {
    table: 'incidentUpdate',
    values: {
      ...{ id, incidentId, state: 'resolved', body: id, displayAt: pastAt, createdAt: pastAt },
      ...{ editedAt: null, isPublic: 1, componentsJson: '[]' },
      ...values,
    },
  };
}

/** What a private update changed: right in form, so that only the scan can find that it got out. */
const privateChangesJson = JSON.stringify([{ id: `${privateTextMark}ChangedId` }]);

/** An incident that is not public, with everything a public one has, each part marked. */
function privateIncident(state: string): ITestRow[] {
  const id = `${draftId}${state}`;
  return [
    { table: 'incident', values: { id, pageId, kind: 'incident', state, origin: 'monitor' } },
    { table: 'incidentComponent', values: { incidentId: id, componentId: 'paymentsapi1' } },
    {
      table: 'incidentUpdate',
      values: {
        incidentId: id,
        state: 'investigating',
        isPublic: 1,
        componentsJson: privateChangesJson,
      },
    },
  ];
}

const outageChanges = [
  {
    ...{ id: 'webhooks0001', oldStatus: 'operational', newStatus: 'degraded_performance' },
    note: `${privateTextMark}ChangeNote`,
  },
  { id: 'paymentsapi1', oldStatus: 'operational', newStatus: 'partial_outage' },
];

const contentRows: readonly ITestRow[] = [
  {
    table: 'page',
    values: {
      ...{ id: pageId, revision: 7, name: 'Larkmoor', timeZone: 'Etc/UTC' },
      settingsJson: JSON.stringify(settings),
    },
  },
  {
    table: 'componentGroup',
    values: {
      ...{ id: 'payments0001', pageId, name: 'Payments', description: 'Money', position: 2 },
      ...{ createdAt: madeAt, updatedAt: madeAt + 1 },
    },
  },
  component('paymentsapi1', {
    ...{ groupId: 'payments0001', name: 'Payments API', description: 'Card payments', position: 1 },
  }),
  component('webhooks0001', { name: 'Webhooks', position: 1, startDate: '2026-11-01' }),
  component('sandbox00001', {
    ...{ name: 'Sandbox', position: 3, isUptimeShown: 0, isShownOnlyWhenDegraded: 1 },
  }),
  component('oldreports01', { name: 'Old reports', position: 4, archivedAt: pastEndAt }),
  { table: 'component', values: { id: archivedId, pageId, groupId: null } },
  span('paymentsapi1', 'operational', madeAt, outageAt),
  span('paymentsapi1', 'partial_outage', outageAt, null),
  span('webhooks0001', 'major_outage', madeAt, madeAt + 1),
  span('webhooks0001', 'operational', madeAt + 1, outageAt),
  span('webhooks0001', 'degraded_performance', outageAt, null),
  {
    table: 'componentStatusSpan',
    values: { componentId: 'sandbox00001', status: 'operational', endedAt: null },
  },
  { table: 'componentStatusSpan', values: { componentId: archivedId } },
  {
    table: 'componentDay',
    values: {
      ...{ componentId: 'webhooks0001', day: '2026-10-03', majorSeconds: 60, partialSeconds: 5 },
    },
  },
  { table: 'componentDay', values: { componentId: 'sandbox00001', day: '2026-10-04' } },
  { table: 'componentCheck', values: { componentId: 'paymentsapi1' } },
  { table: 'componentClaim', values: { componentId: 'paymentsapi1' } },
];

const eventRows: readonly ITestRow[] = [
  publicEvent('outage000001', {
    ...{ state: 'identified', name: 'Some card payments are failing', impactOverride: 'major' },
    ...{ startedAt: outageAt, createdAt: outageAt - 1, publishedAt: outageAt, resolvedAt: null },
    updatedAt: updateAt,
  }),
  publicEvent('slowreports1', {
    ...{ name: 'Reports are slow to load', monitoringAt: pastAt + 1, publishedAt: null },
    ...{ postmortemPublishedAt: pastEndAt + 1, postmortemText: 'A search index was rebuilt.' },
  }),
  publicEvent('upgrade00001', {
    ...{ kind: 'maintenance', state: 'scheduled', name: 'Database upgrade', resolvedAt: null },
    ...{ impact: 'maintenance', scheduledFor: plannedAt, scheduledUntil: plannedEndAt },
  }),
  ...['draft', 'withdrawn', 'dismissed'].flatMap(privateIncident),
  {
    table: 'incidentComponent',
    values: {
      ...{ incidentId: 'outage000001', componentId: 'webhooks0001' },
      status: 'degraded_performance',
    },
  },
  {
    table: 'incidentComponent',
    values: {
      ...{ incidentId: 'outage000001', componentId: 'paymentsapi1' },
      status: 'partial_outage',
    },
  },
  {
    table: 'incidentComponent',
    values: {
      ...{ incidentId: 'slowreports1', componentId: 'oldreports01' },
      status: 'degraded_performance',
    },
  },
  publicUpdate('update000001', 'outage000001', {
    ...{ state: 'investigating', body: 'We are looking into it.', displayAt: outageAt },
    ...{ createdAt: outageAt, editedAt: updateAt, componentsJson: JSON.stringify(outageChanges) },
  }),
  publicUpdate('update000002', 'outage000001', {
    ...{ state: 'identified', body: 'A **server** stopped.', displayAt: updateAt },
    createdAt: updateAt,
  }),
  publicUpdate('update000003', 'slowreports1', { body: 'It is over.' }),
  {
    table: 'incidentUpdate',
    values: {
      incidentId: 'outage000001',
      state: 'draft',
      isPublic: 1,
      componentsJson: privateChangesJson,
    },
  },
  {
    table: 'incidentUpdate',
    values: {
      incidentId: 'outage000001',
      state: 'identified',
      isPublic: 0,
      componentsJson: privateChangesJson,
    },
  },
];

const adminRows: readonly ITestRow[] = [
  { table: 'publication', values: { pageId, behindSince: null, leavesMissingSince: null } },
  { table: 'change', values: { pageId, actorKind: 'member' } },
  publicUpdate('joined000001', 'slowreports1', { displayAt: pastEndAt }),
  { table: 'emergencyEntry', values: { id: 'taken0000001', state: 'takenIn' } },
  { table: 'emergencyEntry', values: { id: 'joined000001', state: 'conflict' } },
  { table: 'emergencyEntry', values: { id: 'waiting00001', state: 'conflict' } },
  { table: 'emergencyEntry', values: { id: 'decided00001', state: 'decided' } },
  { table: 'emergencyEntry', values: { id: 'deleted00001', state: 'takenIn' } },
  { table: 'signal', values: { componentId: 'paymentsapi1', incidentId: `${draftId}draft` } },
  { table: 'member', values: { id: memberId, role: 'owner' } },
  {
    table: 'memberIdentity',
    values: { memberId, issuer: `https://${privateTextMark}Issuer.example.com` },
  },
  { table: 'session', values: { memberId } },
  { table: 'apiToken', values: { scope: 'admin' } },
];

const subscriberRows: readonly ITestRow[] = [
  {
    table: 'subscriber',
    values: {
      ...{ id: subscriberId, pageId, state: 'active' },
      consentJson: JSON.stringify({
        at: madeAt,
        text: `${privateTextMark}ConsentText`,
        source: `${privateTextMark}ConsentSource`,
      }),
    },
  },
  { table: 'subscriberComponent', values: { subscriberId, componentId: 'paymentsapi1' } },
  {
    table: 'notice',
    values: { id: noticeId, pageId, subjectKind: 'incident', subjectId: 'outage000001' },
  },
  { table: 'delivery', values: { noticeId, subscriberId, newerNoticeId: null } },
  { table: 'mailTest', values: { channel: 'email' } },
];

/** A line of the list of other status pages. Of its reads the page says the state and since when, and nothing else. */
const linkedPageRows: readonly ITestRow[] = [
  {
    table: 'linkedPage',
    values: {
      ...{ id: 'supplier0001', pageId, name: 'Supplier', url: 'https://status.example.com' },
      ...{ groupName: 'Suppliers', position: 0, logoKey: 'assets/supplier1.png' },
      isRead: 1,
      ...{ createdAt: madeAt, updatedAt: madeAt },
    },
  },
  {
    table: 'linkedPageRead',
    values: {
      ...{ linkedPageId: 'supplier0001', state: 'operational', stateSince: pastAt },
      readAt: pastEndAt,
    },
  },
];

/**
 * Fills a database with a page that uses everything: an open incident, a past one and a planned downtime that are public,
 * incidents that are not, an archived component, notes, people, keys, a subscriber and a linked page. Every private value is marked.
 *
 * @param database - a database with its tables and no rows.
 * @returns the marks.
 */
export function fillFullDatabase(database: IStatusDatabase): Promise<string[]> {
  return insertMarkedRows(database, [
    ...contentRows,
    ...eventRows,
    ...adminRows,
    ...subscriberRows,
    ...linkedPageRows,
  ]);
}
