import {
  ComponentStatus,
  type IDowntime,
  type IDowntimeChange,
  type IDowntimeOpening,
  type IDowntimeUpdateFields,
  type IIncidentChange,
  type IIncidentOpening,
  IncidentImpact,
  IncidentState,
  pageWords,
} from '@stainlex/status';

import { apiDowntimeStates, apiEventStates } from '../constants/api-incident-states.constant.js';
import type { IApiNamedComponents } from '../interfaces/i-api-named-components.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import {
  isJsonObject,
  readApiChoice,
  readApiIds,
  readApiObject,
  readApiSwitch,
  readApiText,
} from './api-body.function.js';
import { readApiMetadata } from './api-metadata.function.js';
import { readApiMoment } from './api-moment.function.js';
import { createApiRefusal } from './api-refusal.function.js';

/** What a downtime can say of its components: whether they are under maintenance is up to its switches. */
const downtimeStatuses = [ComponentStatus.underMaintenance, ComponentStatus.operational];

/**
 * Reads the object `incident` of a call that needs none.
 *
 * @param body - the body.
 * @returns the object; an empty one when there is none.
 * @throws {RequestRefusedException} 422 when it is something else.
 */
export function readOptionalIncident(body: IJsonObject): IJsonObject {
  return body.incident === undefined ? {} : readApiObject(body, 'incident');
}

/**
 * Tells whether the body of a new incident describes planned downtime, which is an incident at Statuspage.
 *
 * @param part - the object `incident`.
 * @returns whether its state is one of downtime, or, without a state, whether it has a planned time.
 */
export function isApiDowntime(part: IJsonObject): boolean {
  const state = readApiChoice(part, 'status', apiEventStates);
  if (state !== undefined) {
    return apiDowntimeStates.includes(state);
  }
  return ['scheduled_for', 'scheduled_until'].some((name) => (part[name] ?? '') !== '');
}

/**
 * Reads what a call says in an update of either kind.
 *
 * @param part - the object `incident`.
 * @returns the state, the text and whether people are to be told, which is stored and does nothing yet.
 */
export function readApiUpdate(part: IJsonObject): IDowntimeUpdateFields {
  return {
    state: readApiChoice(part, 'status', apiEventStates),
    message: readApiText(part, 'body') ?? undefined,
    isTellingWanted: readApiSwitch(part, 'deliver_notifications'),
  };
}

/**
 * Finds what readers are told when a script sends a state without a text, which `IncidentService` alone would refuse.
 * Whether Statuspage writes something there is UNCONFIRMED.
 *
 * @param state - the state that was sent.
 * @returns the sentence; `undefined` for a state that no public incident has.
 */
export function findUsualMessage(state: IncidentState | undefined): string | undefined {
  const messages = new Map<string | undefined, string>(Object.entries(pageWords.usualUpdates));
  return messages.get(state);
}

/** @returns a name; an empty text for an empty one, which the page refuses. */
function readName(part: IJsonObject): string | undefined {
  const name = readApiText(part, 'name');
  return name === null ? '' : name;
}

/**
 * Reads the components. The reference has the object `components`, a status by id, and the list `component_ids`; its
 * example of a form has a list named `components`.
 */
function readComponents(
  part: IJsonObject,
  statuses: readonly ComponentStatus[],
): IApiNamedComponents {
  const statusById = isJsonObject(part.components) ? part.components : null;
  const chosen = Object.keys(statusById ?? {}).map((id) => ({
    id,
    status: readApiChoice(statusById ?? {}, id, statuses),
  }));
  const lists = [
    statusById === null ? readApiIds(part, 'components') : undefined,
    readApiIds(part, 'component_ids'),
    // The reference lists the empty text among the statuses of a component.
    chosen.some(({ status }) => status === undefined)
      ? chosen.flatMap(({ id, status }) => (status === undefined ? [id] : []))
      : undefined,
  ].filter((list) => list !== undefined);
  return {
    components: chosen.flatMap(({ id, status }) => (status === undefined ? [] : [{ id, status }])),
    listedIds: lists.length === 0 ? undefined : [...new Set(lists.flat())],
  };
}

/**
 * Reads what a call changes about an incident, all of it to be written at once.
 *
 * @param part - the object `incident`.
 * @returns the change. A component that is only listed keeps the status the incident gives it, and one that is not listed
 *   stays in the incident; what Statuspage does with either is UNCONFIRMED.
 */
export function readIncidentChange(part: IJsonObject): IIncidentChange {
  const { components, listedIds } = readComponents(part, Object.values(ComponentStatus));
  const update = readApiUpdate(part);
  return {
    ...update,
    usualMessage: findUsualMessage(update.state),
    metadataJson: readApiMetadata(part),
    name: readName(part),
    impactOverride:
      part.impact_override === null
        ? null
        : readApiChoice(part, 'impact_override', Object.values(IncidentImpact)),
    startedAt: readApiMoment(part, 'started_at'),
    components: components.length === 0 ? undefined : components,
    namedComponentIds: listedIds,
  };
}

/**
 * Reads a new incident.
 *
 * @param part - the object `incident`.
 * @param backfillDate - its `backfill_date`, once read.
 * @returns the incident. One that is `backfilled` or `resolved` is a past one: it began at `started_at`, else at
 *   `backfill_date`, and ended at `resolved_at`, else when it began. The two that Statuspage lacks are what lets its
 *   components count in uptime. A `resolved` one without any time is over now, and has no length. UNCONFIRMED:
 *   `investigating` without a state.
 */
export function readIncidentOpening(
  part: IJsonObject,
  backfillDate: number | undefined,
): IIncidentOpening {
  const { namedComponentIds = [], components = [], ...others } = readIncidentChange(part);
  const { usualMessage: _, ...change } = others;
  const { name = '', state = IncidentState.investigating } = change;
  const chosenIds = new Set(components.map(({ id }) => id));
  const listed = namedComponentIds
    .filter((id) => !chosenIds.has(id))
    .map((id) => ({ id, status: ComponentStatus.operational }));
  const opening = { ...change, name, state, components: [...components, ...listed] };
  const isBackfilled = readApiSwitch(part, 'backfilled') === true;
  const isPast = isBackfilled || state === IncidentState.resolved;
  const described = isPast
    ? { ...opening, ...readPastTimes(part, backfillDate, isBackfilled) }
    : opening;
  return { ...described, message: described.message ?? findUsualMessage(described.state) };
}

/**
 * Reads when a past incident was. One that is backfilled must say it, and the page refuses it otherwise; any other is over
 * now when it has no time.
 */
function readPastTimes(
  part: IJsonObject,
  backfillDate: number | undefined,
  isBackfilled: boolean,
): Pick<IIncidentOpening, 'state' | 'startedAt' | 'displayAt' | 'isOverNow'> {
  const startedAt = readApiMoment(part, 'started_at') ?? backfillDate;
  const displayAt = readApiMoment(part, 'resolved_at') ?? startedAt;
  const isOverNow = !isBackfilled && startedAt === undefined && displayAt === undefined;
  return {
    ...{ state: IncidentState.resolved, startedAt, displayAt },
    isOverNow: isOverNow ? true : undefined,
  };
}

/** Reads what a call sets on a downtime itself, but for its components. */
function readDowntimeFields(part: IJsonObject): Omit<IDowntimeChange, 'componentIds'> {
  return {
    ...readApiUpdate(part),
    metadataJson: readApiMetadata(part),
    name: readName(part),
    scheduledFor: readApiMoment(part, 'scheduled_for'),
    scheduledUntil: readApiMoment(part, 'scheduled_until'),
    isStartAutomatic:
      readApiSwitch(part, 'scheduled_auto_in_progress') ??
      readApiSwitch(part, 'scheduled_auto_transition'),
    isClaimingComponents: readApiSwitch(part, 'auto_transition_to_maintenance_state'),
    isEndAutomatic: readApiSwitch(part, 'scheduled_auto_completed'),
    isReleasingComponents: readApiSwitch(part, 'auto_transition_to_operational_state'),
  };
}

/**
 * Reads a new downtime.
 *
 * @param part - the object `incident`.
 * @returns the downtime. A switch that is left out is on, as on the screens; what it is at Statuspage is UNCONFIRMED.
 * @throws {RequestRefusedException} 422 when it has no start or no end.
 */
export function readDowntimeOpening(part: IJsonObject): IDowntimeOpening {
  const { scheduledFor, scheduledUntil, name = '', ...fields } = readDowntimeFields(part);
  if (scheduledFor === undefined || scheduledUntil === undefined) {
    throw createApiRefusal(
      422,
      'Nothing was saved, because planned downtime needs both `scheduled_for` and `scheduled_until`.',
    );
  }
  const { components, listedIds = [] } = readComponents(part, downtimeStatuses);
  const componentIds = [...new Set([...components.map(({ id }) => id), ...listedIds])];
  return { ...fields, name, scheduledFor, scheduledUntil, componentIds };
}

/**
 * Reads what a call changes about a downtime, all of it to be written at once.
 *
 * @param part - the object `incident`.
 * @param present - the downtime as it is.
 * @returns the change. `component_ids` takes the place of the list there is, since a downtime is about the same components
 *   from its start to its end.
 * @throws {RequestRefusedException} 422 when `components` has one that the downtime is not about.
 */
export function readDowntimeChange(part: IJsonObject, present: IDowntime): IDowntimeChange {
  const { components, listedIds } = readComponents(part, downtimeStatuses);
  const knownIds = new Set([...present.components.map(({ id }) => id), ...(listedIds ?? [])]);
  if (components.some(({ id }) => !knownIds.has(id))) {
    throw createApiRefusal(
      422,
      'Nothing was saved, because `components` names a component that this downtime is not about. To add it, send all its components in `component_ids`.',
    );
  }
  return { ...readDowntimeFields(part), componentIds: listedIds };
}
