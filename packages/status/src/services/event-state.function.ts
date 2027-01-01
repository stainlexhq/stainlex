import type { PageState } from '../interfaces/i-page-state.js';
import {
  stateByImpact,
  stateByStatus,
  troubleStatuses,
} from '../constants/page-states.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IIncidentMarkSource } from '../interfaces/i-incident-mark-source.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';

/** The marks of the states that do not depend on what is affected (F50 look §7). */
const stateByEventState: Partial<Record<PublicEventState, PageState>> = {
  [PublicEventState.resolved]: 'ok',
  [PublicEventState.completed]: 'ok',
  [PublicEventState.cancelled]: 'unknown',
  [PublicEventState.scheduled]: 'scheduled',
};

/**
 * Chooses the mark of an open incident: that of its worst part, or of its impact when it names no failing part.
 *
 * @param incident - the incident, or what is to become one.
 * @returns the mark.
 */
export function resolveIncidentState({ components, impact }: IIncidentMarkSource): PageState {
  const worst = troubleStatuses.find((status) => components.some((one) => one.status === status));
  return worst === undefined ? stateByImpact[impact] : stateByStatus[worst];
}

/**
 * Chooses the colours of the top of a page that is about an open incident.
 *
 * @param incident - the incident.
 * @returns the state. One without an impact has no colour of its own, and the light behind the headline steps back all the
 *   same.
 */
export function resolveIncidentTone(incident: IIncidentMarkSource): PageState {
  const state = resolveIncidentState(incident);
  return state === 'unknown' ? 'degraded' : state;
}

/**
 * Chooses the mark of any event.
 *
 * @param event - the event.
 * @returns the mark.
 */
export function resolveEventState(event: ISiteEvent): PageState {
  const settled = stateByEventState[event.state];
  if (settled !== undefined) return settled;
  return event.kind === EventKind.maintenance ? 'maintenance' : resolveIncidentState(event);
}
