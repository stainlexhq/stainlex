import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteStatusSpan } from '../interfaces/i-site-status-span.js';
import {
  createDowntimeModel,
  createGoodDayModel,
  createIncidentModel,
} from './front-page-models.spec-support.js';
import {
  claim,
  createDowntime,
  createEvent,
  createUpdate,
} from './site-model-parts.spec-support.js';

const { cancelled, investigating, resolved } = PublicEventState;

/** When the parts of the example page were made: 14 August 2026. */
const partsMadeAt = Date.parse('2026-08-14T09:00Z');

/** What each part showed besides "operational": from when, until when, and what. */
const troubleById = new Map<string, readonly [string, string, ComponentStatus]>([
  ['refunds', ['2026-10-14T13:00Z', '2026-10-14T14:00Z', ComponentStatus.majorOutage]],
  ['webhooks', ['2026-10-03T13:00Z', '2026-10-03T14:00Z', ComponentStatus.partialOutage]],
  ['reports', ['2026-12-22T15:05Z', '2026-12-22T16:40Z', ComponentStatus.degradedPerformance]],
]);

/** @returns what a part showed, one status after the other, from a time on. */
function createSpans(id: string, startedAtMs: number): ISiteStatusSpan[] {
  const status = ComponentStatus.operational;
  const trouble = troubleById.get(id);
  if (trouble === undefined) return [{ status, startedAtMs, endedAtMs: null }];
  const [from, until] = [Date.parse(trouble[0]), Date.parse(trouble[1])];
  return [
    { status, startedAtMs, endedAtMs: from },
    { status: trouble[2], startedAtMs: from, endedAtMs: until },
    { status, startedAtMs: until, endedAtMs: null },
  ];
}

/** @returns a part with the spans its figures come from; the sandbox joined on 5 November. */
function withSpans(component: ISiteComponent): ISiteComponent {
  const { id, uptime } = component;
  const startedAtMs = id === 'sandbox' ? Date.parse('2026-11-05T15:00Z') : partsMadeAt;
  return {
    ...component,
    createdAtMs: startedAtMs,
    uptime: uptime === null ? null : { ...uptime, spans: createSpans(id, startedAtMs) },
  };
}

/** @returns an incident that is over, with everything a team can write about one. */
export function createFinishedIncident(): ISiteEvent {
  const over = createUpdate(
    'u-late-2',
    resolved,
    '2026-10-03T14:00Z',
    'All messages of the morning have arrived. **None were lost.**',
  );
  return createEvent('late-webhooks', 'Webhooks arrive late', '2026-10-03T13:00Z', {
    state: resolved,
    impact: IncidentImpact.major,
    resolvedAtMs: Date.parse('2026-10-03T14:00Z'),
    updatedAtMs: Date.parse('2026-10-03T14:20Z'),
    components: [claim('webhooks', 'Webhooks', ComponentStatus.partialOutage)],
    updates: [
      { ...over, editedAtMs: Date.parse('2026-10-03T14:20Z') },
      createUpdate(
        'u-late-1',
        investigating,
        '2026-10-03T13:08Z',
        'Webhooks arrive up to an hour late. What you can do meanwhile:\n\n' +
          '- read the state of a payment with `GET /payments/{id}`;\n' +
          '- leave your server as it is, since every message is [sent again](https://larkmoor.example/docs/webhooks).',
      ),
    ],
    postmortem: {
      publishedAtMs: Date.parse('2026-10-06T15:00Z'),
      text:
        'A queue filled up because one of its three workers had stopped, and nothing told us.\n\n' +
        '## What happened\n\n' +
        '| Time | What |\n| --- | --- |\n| 08:41 | A worker stops after an update |\n' +
        '| 09:00 | Messages begin to wait |\n| 09:52 | The worker is started again |\n\n' +
        '## What we changed\n\n' +
        '1. An alert when a message waits longer than a minute.\n' +
        '2. Two spare workers instead of none.\n\n' +
        '> No message was lost, and none was sent twice.',
    },
  });
}

/** @returns the page during an incident, with a history from August on: an empty November and a cancelled downtime. */
export function createHistoryModel(): ISiteModel {
  const model = createIncidentModel();
  const events = model.events.map((event) =>
    event.id === 'late-webhooks' ? createFinishedIncident() : event,
  );
  const network = createDowntime(
    'network',
    'Network work in the second data centre',
    ['2026-10-25T04:00Z', '2026-10-25T06:00Z'],
    {
      state: cancelled,
      resolvedAtMs: Date.parse('2026-10-20T15:00Z'),
      updatedAtMs: Date.parse('2026-10-20T15:00Z'),
      updates: [
        createUpdate('u-network', cancelled, '2026-10-20T15:00Z', 'We found a way without it.'),
      ],
    },
  );
  const place = events.findIndex(({ id }) => id === 'refunds-down');
  return {
    ...model,
    components: model.components.map(withSpans),
    events: [...events.slice(0, place), network, ...events.slice(place)],
  };
}

/** @returns the page on a day without trouble. */
export function createQuietModel(): ISiteModel {
  const model = createGoodDayModel();
  return { ...model, components: model.components.map(withSpans) };
}

/** @returns the page on 10 January 2027, whose 90 days touch four months. */
export function createJanuaryModel(): ISiteModel {
  const model = createDowntimeModel();
  return { ...model, components: model.components.map(withSpans) };
}
