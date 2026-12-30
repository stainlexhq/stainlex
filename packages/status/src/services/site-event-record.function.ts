import { usualTelling } from '../constants/usual-telling.constant.js';
import { finalDowntimeStates } from '../constants/downtime-moves.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate, IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import { describeDowntimeParts } from './downtime-fields.function.js';

const incidentStates: ReadonlyMap<string, IncidentState> = new Map(
  Object.values(IncidentState).map((state) => [state, state]),
);
const publicStates: ReadonlyMap<string, PublicEventState> = new Map(
  Object.values(PublicEventState).map((state) => [state, state]),
);

/** What a model says about components, to name them in the page's order. */
type NamedComponents = ReadonlyArray<Pick<ISiteComponent, 'id' | 'name'>>;

/** An event as readers see it, and as the rules for incidents and downtime take it. */
export type EventRecord = IIncident | IDowntime;

/** @returns whether a record is one of planned downtime. */
export function isDowntimeRecord(record: EventRecord): record is IDowntime {
  return 'steps' in record;
}

/**
 * Turns a public event back into the record the rules work on (F50, design part 1 §5.4), so that a change without the admin
 * goes through the same rules as one with it.
 *
 * @remarks
 * What is not public is not known: an impact somebody set by hand, the switches of a downtime, the updates of a draft, and
 * what the team keeps for itself.
 * The merge does without the first, the usual switches stand for the second, and the last decide nothing once an incident is
 * public.
 *
 * @param event - the public event.
 * @returns the record.
 */
export function toEventRecord(event: ISiteEvent): EventRecord {
  const incident = toIncidentRecord(event);
  const { scheduledForMs, scheduledUntilMs } = event;
  if (event.kind !== EventKind.maintenance) return incident;
  if (scheduledForMs === null || scheduledUntilMs === null) {
    throw new Error(`The downtime ${event.id} on the page has no window.`);
  }
  const { components } = incident;
  return {
    ...incident,
    ...describeDowntimeParts({
      ...{ name: event.name, scheduledFor: scheduledForMs, scheduledUntil: scheduledUntilMs },
      componentIds: components.map(({ id }) => id),
      ...{ isStartAutomatic: true, isEndAutomatic: true },
      isClaimingComponents: components.some(
        ({ status }) => status === ComponentStatus.underMaintenance,
      ),
      isReleasingComponents: !isEndedWithoutRelease(incident),
      ...usualTelling,
    }),
    components,
  };
}

/** Turns what both kinds of events have in common into a record. */
function toIncidentRecord(event: ISiteEvent): IIncident {
  return {
    ...{ id: event.id, state: toIncidentState(event.state), name: event.name },
    ...{ impact: event.impact, impactOverride: null, origin: IncidentOrigin.person },
    ...{ isAutomatic: false, isBackfilled: false, startedAt: event.startedAtMs },
    ...{ createdAt: event.publishedAtMs, updatedAt: event.updatedAtMs },
    ...{ publishedAt: event.publishedAtMs, monitoringAt: event.monitoringAtMs },
    ...{ resolvedAt: event.resolvedAtMs, metadataJson: null },
    components: event.components.map(({ componentId: id, status }) => ({ id, status })),
    updates: toUpdateRecords(event.updates.toReversed()),
  };
}

/** Turns public updates, the oldest first, into records. */
function toUpdateRecords(updates: readonly ISiteEventUpdate[]): IIncidentUpdate[] {
  /** The last word on each component so far. */
  const statuses = new Map<string, ComponentStatus>();
  return updates.map((update, place) => {
    const stateBefore = updates[place - 1]?.state ?? null;
    const components = toUpdateComponentRecords(update, stateBefore, statuses);
    if (update.state !== PublicEventState.resolved) {
      components.forEach(({ id, newStatus }) => statuses.set(id, newStatus));
    }
    return {
      ...{ id: update.id, state: toIncidentState(update.state), body: update.text },
      ...{ displayAt: update.displayAtMs, createdAt: update.createdAtMs },
      ...{ editedAt: update.editedAtMs, isPublic: true, isTellingWanted: true, components },
    };
  });
}

/**
 * Works out which of an update's components its maker named. The page also lists those an update speaks of only because it
 * resolved the incident or reopened it, and such a one must follow an update that comes late.
 */
function toUpdateComponentRecords(
  { components, state }: ISiteEventUpdate,
  stateBefore: PublicEventState | null,
  statuses: ReadonlyMap<string, ComponentStatus>,
): IIncidentUpdateComponent[] {
  const wasResolved = stateBefore === PublicEventState.resolved;
  return components.map(({ componentId: id, newStatus, oldStatus }) => {
    const isNews = !wasResolved || statuses.get(id) !== newStatus;
    const isSaid = state === PublicEventState.resolved ? wasResolved : isNews;
    return { id, oldStatus, newStatus, isSaid };
  });
}

/** Tells whether a downtime was completed and left its components under maintenance, which its last update then says. */
function isEndedWithoutRelease({ components, updates }: IIncident): boolean {
  const end = updates.find(({ state }) => finalDowntimeStates.includes(state));
  const isClaiming = components.some(({ status }) => status === ComponentStatus.underMaintenance);
  return end?.state === IncidentState.completed && isClaiming && end.components.length === 0;
}

/**
 * Turns a record into what readers see of it, as `SiteModelMapperService` does with the rows of the database.
 *
 * @param record - the incident or the downtime, with all that follows from its updates.
 * @param pageComponents - the components on the page, in its order.
 * @param replaced - the event as it was; `null` for a new one. It has the names of components that have left the page, and
 *   the postmortem.
 * @returns the event.
 */
export function toSiteEvent(
  record: EventRecord,
  pageComponents: NamedComponents,
  replaced: ISiteEvent | null,
): ISiteEvent {
  const named = listNamedComponents(pageComponents, replaced);
  const { scheduledFor = null, scheduledUntil = null } = isDowntimeRecord(record) ? record : {};
  return {
    id: record.id,
    kind: isDowntimeRecord(record) ? EventKind.maintenance : EventKind.incident,
    ...{ state: toPublicState(record.state), name: record.name, impact: record.impact },
    ...{ publishedAtMs: record.publishedAt ?? record.createdAt, updatedAtMs: record.updatedAt },
    ...{ startedAtMs: record.startedAt, monitoringAtMs: record.monitoringAt },
    ...{ resolvedAtMs: record.resolvedAt },
    ...{ scheduledForMs: scheduledFor, scheduledUntilMs: scheduledUntil },
    postmortem: replaced?.postmortem ?? null,
    components: toEventComponents(record.components, named),
    updates: record.updates.toReversed().map((update) => toSiteUpdate(update, named)),
  };
}

/** Turns what an event says of components into what readers see, in the page's order. */
function toEventComponents(
  components: readonly IClaimedStatus[],
  named: NamedComponents,
): ISiteEvent['components'] {
  const statuses = new Map(components.map(({ id, status }) => [id, status]));
  return named.flatMap(({ id, name }) => {
    const status = statuses.get(id);
    return status === undefined ? [] : [{ componentId: id, name, status }];
  });
}

/** Turns an update into what readers see. */
function toSiteUpdate(update: IIncidentUpdate, named: NamedComponents): ISiteEventUpdate {
  const changes = new Map(update.components.map((change) => [change.id, change]));
  return {
    ...{ id: update.id, state: toPublicState(update.state), text: update.body },
    ...{ displayAtMs: update.displayAt, createdAtMs: update.createdAt },
    editedAtMs: update.editedAt,
    components: named.flatMap(({ id, name }) => {
      const change = changes.get(id);
      if (change === undefined) return [];
      return [{ componentId: id, name, oldStatus: change.oldStatus, newStatus: change.newStatus }];
    }),
  };
}

/** @returns the components on the page in its order, then those only the event still names. */
function listNamedComponents(
  pageComponents: NamedComponents,
  event: ISiteEvent | null,
): NamedComponents {
  const names = new Map(pageComponents.map(({ id, name }) => [id, name]));
  const known = [
    ...(event?.components ?? []),
    ...(event?.updates.flatMap(({ components }) => components) ?? []),
  ];
  for (const { componentId, name } of known) {
    if (!names.has(componentId)) names.set(componentId, name);
  }
  return [...names].map(([id, name]) => ({ id, name }));
}

/** @returns a public state as the rules name it. */
function toIncidentState(state: PublicEventState): IncidentState {
  return requireState(incidentStates, state);
}

/** @returns a state as readers see it. */
function toPublicState(state: IncidentState): PublicEventState {
  return requireState(publicStates, state);
}

/** @returns the state with a name; throws when readers may not see it. */
function requireState<TState>(states: ReadonlyMap<string, TState>, name: string): TState {
  const state = states.get(name);
  if (state === undefined) throw new Error(`"${name}" is no public state.`);
  return state;
}
