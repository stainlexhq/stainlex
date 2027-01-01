import { usualTelling } from '../constants/usual-telling.constant.js';
import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { mergeFields } from './change-texts.function.js';
import { describeDowntimeParts } from './downtime-fields.function.js';
import { originOfMaker } from './incident-opening.function.js';

/** @returns all the fields of a new downtime: what its maker left out is on, as in design part 2 §8.2. */
export function resolveOpeningFields(opening: IDowntimeOpening): IDowntimeFields {
  const { name, scheduledFor, scheduledUntil, componentIds } = opening;
  const { isStartAutomatic, isClaimingComponents, isEndAutomatic, isReleasingComponents } = opening;
  const { isReminding, isTellingStart, isTellingEnd } = opening;
  const usual: IDowntimeFields = {
    ...{ name, scheduledFor, scheduledUntil, componentIds: [] },
    ...{ isStartAutomatic: true, isClaimingComponents: true },
    ...{ isEndAutomatic: true, isReleasingComponents: true },
    ...usualTelling,
  };
  return mergeFields(usual, {
    ...{ componentIds, isStartAutomatic, isClaimingComponents },
    ...{ isEndAutomatic, isReleasingComponents },
    ...{ isReminding, isTellingStart, isTellingEnd },
  });
}

/**
 * Turns what a maker says of a new downtime into the downtime (F50, SP-52).
 *
 * @param opening - what the maker says, with both ids.
 * @param maker - what kind of maker it is.
 * @param atMs - the time now.
 * @returns the downtime with its first update. What follows from the update is still to be worked out.
 */
export function describeNewDowntime(
  opening: IDowntimeOpening & Required<Pick<IDowntimeOpening, 'id' | 'updateId'>>,
  maker: ChangeActorKind,
  atMs: number,
): IDowntime {
  const { id, updateId, state = IncidentState.scheduled } = opening;
  const { message = '', displayAt = atMs, scheduledFor, isTellingWanted = true } = opening;
  const { metadataJson = null } = opening;
  const update: IIncidentUpdate = {
    ...{ id: updateId, state, body: message, displayAt, createdAt: atMs, editedAt: null },
    ...{ isPublic: true, isTellingWanted, components: [] },
  };
  return {
    ...describeDowntimeParts(resolveOpeningFields(opening)),
    ...{ id, state, impact: IncidentImpact.maintenance, impactOverride: null },
    origin: originOfMaker.get(maker) ?? IncidentOrigin.person,
    ...{ isAutomatic: false, isBackfilled: false, startedAt: scheduledFor },
    ...{ createdAt: atMs, updatedAt: atMs, publishedAt: null },
    ...{ monitoringAt: null, resolvedAt: null, metadataJson, updates: [update] },
  };
}
