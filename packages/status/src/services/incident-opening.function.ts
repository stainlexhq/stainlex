import { publicIncidentStates } from '../constants/incident-moves.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import { toUpdateComponents } from './incident-update.function.js';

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
  opening: IIncidentOpening & Required<Pick<IIncidentOpening, 'id' | 'updateId'>>,
  maker: ChangeActorKind,
  atMs: number,
): IIncident {
  assertPastTimes(opening);
  const { id, updateId, state, name, message = '', components = [] } = opening;
  const { displayAt = atMs, startedAt = displayAt, impactOverride = null } = opening;
  const { isTellingWanted = true } = opening;
  const update = {
    ...{ id: updateId, state, body: message, displayAt, createdAt: atMs, editedAt: null },
    ...{ isPublic: publicIncidentStates.includes(state), isTellingWanted },
    components: toUpdateComponents(components, state),
  };
  return {
    ...{ id, state, name, impact: IncidentImpact.none, impactOverride },
    origin: originOfMaker.get(maker) ?? IncidentOrigin.person,
    ...{ isAutomatic: maker === ChangeActorKind.monitor, isBackfilled: false },
    ...{ startedAt, createdAt: atMs, updatedAt: atMs, publishedAt: null },
    ...{ monitoringAt: null, resolvedAt: null, components: [], updates: [update] },
  };
}

/** Refuses a past incident without its start or its end: a guess would count in uptime. */
function assertPastTimes({ state, startedAt, displayAt }: IIncidentOpening): void {
  const hasBothTimes = startedAt !== undefined && displayAt !== undefined;
  if (state === IncidentState.resolved && !hasBothTimes) {
    throw new ChangeRefusedException(ChangeRefusal.pastTimesMissing);
  }
}
