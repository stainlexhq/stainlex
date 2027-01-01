import { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { NoticeKind } from '../enums/notice-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IEventMailRequest } from '../interfaces/i-event-mail-request.js';
import type { IMailPage } from '../interfaces/i-mail-page.js';
import type { IMailSample } from '../interfaces/i-mail-sample.js';
import type { IMailSubscriber } from '../interfaces/i-mail-subscriber.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';

/** A company that does not exist, with a logo that is a drawing in the address itself, so that nothing is fetched. */
export const larkmoorPage: IMailPage = {
  name: 'Larkmoor',
  url: 'https://status.larkmoor.example',
  subscriberUrl: 'https://status-mail.larkmoor.example',
  timeZone: 'Europe/London',
  logoUrl: null,
  accentColour: null,
};

/** A second company, with a logo, in another zone. */
export const haverstockPage: IMailPage = {
  name: 'Haverstock Pay',
  url: 'https://status.haverstock.example',
  subscriberUrl: 'https://status-mail.haverstock.example',
  timeZone: 'America/New_York',
  logoUrl: `data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='140' height='28' viewBox='0 0 140 28'><rect x='0' y='4' width='20' height='20' rx='4' fill='#0c7552'/><text x='28' y='20' font-family='Helvetica,Arial,sans-serif' font-size='16' font-weight='600' fill='#4a9c7b'>Haverstock</text></svg>",
  )}`,
  accentColour: null,
};

/** A person who chose the whole page. */
export const wholePageReader: IMailSubscriber = {
  address: 'ada.okafor@example.com',
  linkToken: 'k3Vq9xT2mWb7LpR4',
  componentNames: null,
};

/** A person who chose two components of Larkmoor. */
export const componentReader: IMailSubscriber = {
  address: 'mei.tanaka@example.com',
  linkToken: 'hP5nC8zJ1dYs6Qe0',
  componentNames: ['Webhooks', 'Payments API'],
};

/** A person who chose a component of Haverstock Pay. */
export const haverstockReader: IMailSubscriber = {
  address: 'tomas.reyes@example.com',
  linkToken: 'v2LxD7oQ4bNf9Ta3',
  componentNames: ['Card payments'],
};

/** @returns a moment, from a time given in UTC. */
export function atUtc(time: string): number {
  return Date.parse(`${time}Z`);
}

/** @returns an update, with what an update needs and nothing else. */
export function makeUpdate(
  id: string,
  state: PublicEventState,
  time: string,
  text: string,
): ISiteEventUpdate {
  return {
    id,
    state,
    text,
    displayAtMs: atUtc(time),
    createdAtMs: atUtc(time),
    editedAtMs: null,
    components: [],
  };
}

/** @returns an event, with the least that a mail needs of it. */
export function makeEvent(
  fields: Pick<ISiteEvent, 'id' | 'kind' | 'name' | 'state' | 'startedAtMs' | 'updates'> &
    Partial<ISiteEvent>,
): ISiteEvent {
  return {
    impact: IncidentImpact.minor,
    publishedAtMs: fields.startedAtMs,
    updatedAtMs: fields.updates[0]?.createdAtMs ?? fields.startedAtMs,
    monitoringAtMs: null,
    resolvedAtMs: null,
    scheduledForMs: null,
    scheduledUntilMs: null,
    postmortem: null,
    components: [],
    ...fields,
  };
}

const webhooksComponent = (status: ComponentStatus): ISiteEvent['components'] => [
  { componentId: 'cmp_webhooks', name: 'Webhooks', status },
];

const webhooksResolved = makeUpdate(
  'upd_dw_3',
  PublicEventState.resolved,
  '2026-12-15T16:41:00',
  'Webhook deliveries are back to normal, and the backlog is cleared. Every event from 14:02 to 16:20 was delivered, in order. Nothing needs to be sent again.',
);
const webhooksIdentified = makeUpdate(
  'upd_dw_2',
  PublicEventState.identified,
  '2026-12-15T15:10:00',
  'A queue that holds webhook events stopped taking new work after a deploy at 14:00. We have rolled the deploy back and are draining the queue. About 6,400 events are waiting. Deliveries are arriving late, not lost.',
);
const webhooksInvestigating = makeUpdate(
  'upd_dw_1',
  PublicEventState.investigating,
  '2026-12-15T14:21:00',
  'Webhooks to your endpoints are arriving several minutes late. We are looking into it.',
);

const cardsMonitoring = makeUpdate(
  'upd_cp_3',
  PublicEventState.monitoring,
  '2026-12-17T15:12:00',
  'The fix is live and card payments are succeeding again. We are watching the error rate for the next hour.\n\nIf a payment failed with code `issuer_unavailable` between 09:11 and 10:05, it was not charged. Please retry it.',
);
const cardsIdentified: ISiteEventUpdate = {
  ...makeUpdate(
    'upd_cp_2',
    PublicEventState.identified,
    '2026-12-17T14:36:00',
    'One of our two card acquirers is declining about 1 payment in 4 with a generic error. We have moved traffic to the other acquirer, and are waiting for the first one to confirm what went wrong.',
  ),
  editedAtMs: atUtc('2026-12-17T14:52:00'),
};
const cardsInvestigating = makeUpdate(
  'upd_cp_1',
  PublicEventState.investigating,
  '2026-12-17T14:11:00',
  'Some card payments are failing. Bank transfers and Pay by Bank are not affected.',
);

const upgradePlanned = makeUpdate(
  'upd_db_1',
  PublicEventState.scheduled,
  '2026-12-28T11:00:00',
  'We are moving the primary database to a larger instance, and applying the PostgreSQL 16.6 patch release. During the window the API answers read requests and refuses writes with `503`. Webhooks queue and go out afterwards. Nothing to change on your side.',
);
const upgradeBegun = makeUpdate(
  'upd_db_2',
  PublicEventState.inProgress,
  '2027-01-10T22:00:00',
  'The maintenance has begun. Writes are refused until about 23:30.',
);
const upgradeDone = makeUpdate(
  'upd_db_3',
  PublicEventState.completed,
  '2027-01-10T23:12:00',
  'The upgrade is finished, and the API takes writes again. It took 1 hour 12 minutes, 18 minutes less than planned. Queued webhooks are going out now.',
);
const upgradeCancelled = makeUpdate(
  'upd_db_2',
  PublicEventState.cancelled,
  '2027-01-08T09:30:00',
  'We have called this off. A check on the new instance found a problem with replication that we want to fix first. We will plan a new window and tell you at least 7 days before.',
);

const makeUpgrade = (updates: ISiteEvent['updates'], state: PublicEventState): ISiteEvent =>
  makeEvent({
    id: 'dwn_db_upgrade',
    kind: EventKind.maintenance,
    name: 'Database upgrade',
    state,
    impact: IncidentImpact.maintenance,
    startedAtMs: atUtc('2027-01-10T22:00:00'),
    scheduledForMs: atUtc('2027-01-10T22:00:00'),
    scheduledUntilMs: atUtc('2027-01-10T23:30:00'),
    components: [
      { componentId: 'cmp_api', name: 'Payments API', status: ComponentStatus.underMaintenance },
      ...webhooksComponent(ComponentStatus.underMaintenance),
    ],
    updates,
  });

const makeDelayedWebhooks = (updates: ISiteEvent['updates'], state: PublicEventState): ISiteEvent =>
  makeEvent({
    id: 'inc_delayed_webhooks',
    kind: EventKind.incident,
    name: 'Delayed webhook deliveries',
    state,
    startedAtMs: atUtc('2026-12-15T14:02:00'),
    resolvedAtMs: state === PublicEventState.resolved ? atUtc('2026-12-15T16:41:00') : null,
    components: webhooksComponent(
      state === PublicEventState.resolved
        ? ComponentStatus.operational
        : ComponentStatus.degradedPerformance,
    ),
    updates,
  });

const cardDeclines = makeEvent({
  id: 'inc_card_declines',
  kind: EventKind.incident,
  name: 'Card payments declined for some customers',
  state: PublicEventState.monitoring,
  impact: IncidentImpact.major,
  startedAtMs: atUtc('2026-12-17T14:11:00'),
  components: [
    { componentId: 'cmp_cards', name: 'Card payments', status: ComponentStatus.partialOutage },
    {
      componentId: 'cmp_checkout',
      name: 'Hosted checkout',
      status: ComponentStatus.degradedPerformance,
    },
  ],
  updates: [cardsMonitoring, cardsIdentified, cardsInvestigating],
});

/** @returns the request for a mail about an update of an event, to the person given. */
function toUpdateRequest(
  page: IMailPage,
  event: ISiteEvent,
  update: ISiteEventUpdate,
  subscriber: IMailSubscriber,
): IEventMailRequest {
  return { kind: NoticeKind.update, page, event, update, subscriber };
}

const planning = makeUpgrade([upgradePlanned], PublicEventState.scheduled);

/**
 * Every kind of mail, with invented companies and text of the length that people write (F50, task 1792): what the user looks at,
 * and what the specs make mails of.
 */
export const mailSamples: readonly IMailSample[] = [
  {
    id: 'confirm',
    label: 'Confirm',
    request: { ...wholePageReader, kind: NoticeKind.confirm, page: larkmoorPage },
  },
  {
    id: 'manage-link',
    label: 'Link to manage',
    request: {
      kind: NoticeKind.manage,
      page: haverstockPage,
      ...haverstockReader,
    },
  },
  {
    ...{ id: 'test', label: 'Test email' },
    request: {
      ...{ ...wholePageReader, kind: NoticeKind.welcomeTest, page: larkmoorPage },
      screenUrl: 'https://status-admin.larkmoor.example/subscribers/test',
    },
  },
  {
    id: 'new-incident',
    label: 'New incident',
    request: toUpdateRequest(
      larkmoorPage,
      makeDelayedWebhooks([webhooksInvestigating], PublicEventState.investigating),
      webhooksInvestigating,
      wholePageReader,
    ),
  },
  {
    id: 'update',
    label: 'Update',
    request: toUpdateRequest(haverstockPage, cardDeclines, cardsMonitoring, haverstockReader),
  },
  {
    id: 'resolved',
    label: 'Resolved',
    request: toUpdateRequest(
      larkmoorPage,
      makeDelayedWebhooks(
        [webhooksResolved, webhooksIdentified, webhooksInvestigating],
        PublicEventState.resolved,
      ),
      webhooksResolved,
      componentReader,
    ),
  },
  {
    id: 'planned',
    label: 'Planned downtime',
    request: toUpdateRequest(larkmoorPage, planning, upgradePlanned, wholePageReader),
  },
  {
    id: 'reminder',
    label: 'Reminder',
    request: {
      ...toUpdateRequest(larkmoorPage, planning, upgradePlanned, wholePageReader),
      kind: NoticeKind.reminder,
    },
  },
  {
    id: 'begins',
    label: 'Downtime begins',
    request: toUpdateRequest(
      larkmoorPage,
      makeUpgrade([upgradeBegun, upgradePlanned], PublicEventState.inProgress),
      upgradeBegun,
      wholePageReader,
    ),
  },
  {
    id: 'ends',
    label: 'Downtime ends',
    request: toUpdateRequest(
      larkmoorPage,
      makeUpgrade([upgradeDone, upgradeBegun, upgradePlanned], PublicEventState.completed),
      upgradeDone,
      wholePageReader,
    ),
  },
  {
    id: 'cancelled',
    label: 'Cancelled',
    request: toUpdateRequest(
      larkmoorPage,
      makeUpgrade([upgradeCancelled, upgradePlanned], PublicEventState.cancelled),
      upgradeCancelled,
      componentReader,
    ),
  },
];
