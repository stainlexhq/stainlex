import { publicIncidentStates } from '../constants/incident-moves.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { toUpdateComponents } from './incident-update.function.js';

/** What a maker says of a new incident, with both ids. */
type NewOpening = IIncidentOpening & Required<Pick<IIncidentOpening, 'id' | 'updateId'>>;

/** What a maker's incidents are said to come from; a person's when it is not here. */
export const originOfMaker: ReadonlyMap<ChangeActorKind, IncidentOrigin> = new Map([
  [ChangeActorKind.monitor, IncidentOrigin.monitor],
  [ChangeActorKind.emergency, IncidentOrigin.emergency],
  [ChangeActorKind.import, IncidentOrigin.import],
]);

/**
 * Turns what a maker says of a new incident into the incident (F50, SP-29, SP-44).
 *
 * @param opening - what the maker says, with both ids.
 * @param maker - what kind of maker it is.
 * @param atMs - the time now.
 * @returns the incident with its first update. What follows from the update is still to be worked out.
 * @throws {ChangeRefusedException} when a past incident does not say when it was.
 */
export function describeNewIncident(
  opening: NewOpening,
  maker: ChangeActorKind,
  atMs: number,
): IIncident {
  assertPastTimes(opening);
  const { id, state, name, displayAt = atMs, metadataJson = null } = opening;
  const { startedAt = displayAt, impactOverride = null } = opening;
  return {
    ...{ id, state, name, impact: IncidentImpact.none, impactOverride, metadataJson },
    origin: originOfMaker.get(maker) ?? IncidentOrigin.person,
    ...{ isAutomatic: maker === ChangeActorKind.monitor, isBackfilled: false },
    ...{ startedAt, createdAt: atMs, updatedAt: atMs, publishedAt: null },
    ...{ monitoringAt: null, resolvedAt: null, components: [] },
    updates: [describeFirstUpdate(opening, displayAt, atMs)],
  };
}

/** @returns the update a new incident begins with. */
function describeFirstUpdate(
  { updateId: id, state, message: body = '', components = [], isTellingWanted = true }: NewOpening,
  displayAt: number,
  atMs: number,
): IIncidentUpdate {
  return {
    ...{ id, state, body, displayAt, createdAt: atMs, editedAt: null, isTellingWanted },
    isPublic: publicIncidentStates.includes(state),
    components: toUpdateComponents(components, state),
  };
}

/**
 * Refuses a past incident without its start or its end, because a guess would count in uptime; not one whose maker says
 * that it has no length.
 */
function assertPastTimes({ state, startedAt, displayAt, isOverNow }: IIncidentOpening): void {
  const hasBothTimes = isOverNow === true || (startedAt !== undefined && displayAt !== undefined);
  if (state === IncidentState.resolved && !hasBothTimes) {
    throw new ChangeRefusedException(ChangeRefusal.pastTimesMissing);
  }
}
