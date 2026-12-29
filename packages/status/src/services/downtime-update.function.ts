import { pageWords } from '../constants/page-words.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeUpdateFields } from '../interfaces/i-downtime-update-fields.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { mergeFields } from './change-texts.function.js';
import {
  assertComponentsPlanned,
  assertDowntimeFields,
  assertSettledFieldsKept,
  describeDowntimeParts,
  toDowntimeFields,
} from './downtime-fields.function.js';
import { assertDowntimeMoveAllowed, assertNextMoveKept } from './downtime-move.function.js';
import { assertUpdateText, orderIncidentUpdates } from './incident-check.function.js';
import { describeNextUpdate } from './incident-update.function.js';
import { assertMomentsInRange } from './moment-range.function.js';

/**
 * What readers are told when a move has no text. `/api/v2` has no state for a cancelled downtime, so there only this text
 * says it (design part 2 §8.3).
 */
const usualTexts: ReadonlyMap<IncidentState, string> = new Map([
  [IncidentState.inProgress, pageWords.events.maintenanceBegun],
  [IncidentState.verifying, pageWords.events.maintenanceChecked],
  [IncidentState.completed, pageWords.events.maintenanceFinished],
  [IncidentState.cancelled, pageWords.events.maintenanceCancelled],
]);

/** An update still to be put into the timeline of a downtime. */
export type NewDowntimeUpdate = IDowntimeUpdateFields &
  Required<Pick<IDowntimeUpdateFields, 'updateId'>>;

/**
 * Changes the fields of a downtime itself (F50, SP-53, SP-59).
 *
 * @param maker - who asks for it.
 * @param present - the downtime as it is.
 * @param fields - what is to change; a field left out stays.
 * @param spokenOfIds - the components the maker speaks of, which the downtime must be about.
 * @returns the downtime with its new fields. What follows from them is still to be worked out.
 * @throws {ChangeRefusedException} when it is over, or has begun and something settled was to change, or a field does not
 *   fit.
 */
export function describeChangedDowntime(
  maker: ChangeActorKind,
  present: IDowntime,
  fields: Partial<IDowntimeFields>,
  spokenOfIds: readonly string[] = [],
): IDowntime {
  assertDowntimeMoveAllowed(maker, present, [present.state, present.state]);
  const { scheduledFor, scheduledUntil } = fields;
  assertMomentsInRange({ scheduledFor, scheduledUntil });
  const presentFields = toDowntimeFields(present);
  const changedFields = mergeFields(presentFields, fields);
  assertDowntimeFields(changedFields);
  assertComponentsPlanned(changedFields, spokenOfIds);
  assertSettledFieldsKept(present, presentFields, changedFields);
  return { ...present, ...describeDowntimeParts(changedFields) };
}

/**
 * Puts a new update in its place among those of a downtime (F50, SP-53; design part 1 §5.4).
 *
 * @param maker - who asks for it.
 * @param present - the downtime as it is.
 * @param fields - what the update says; a state left out stays.
 * @param atMs - the time now.
 * @returns all updates in the order of their times.
 * @throws {ChangeRefusedException} when the move is not in the table, or a text or a time does not fit.
 */
export function addDowntimeUpdate(
  maker: ChangeActorKind,
  present: IDowntime,
  fields: NewDowntimeUpdate,
  atMs: number,
): IIncidentUpdate[] {
  assertMomentsInRange({ displayAt: fields.displayAt });
  const fitting = withFittingTime(maker, present, fields);
  const { update: described, from } = describeNextUpdate(present, fitting, atMs);
  const update = withUsualText(described, from);
  assertDowntimeMoveAllowed(maker, present, [from, update.state]);
  assertUpdateText(update);
  const updates = orderDowntimeUpdates([...present.updates, update], atMs, fields.displayAt);
  assertNextMoveKept(updates, update);
  return updates;
}

/**
 * @returns what a maker says. A late step of the clock, dated before something that was said since, takes the time of that:
 *   the clock can choose no other, and must not be stuck.
 */
function withFittingTime(
  maker: ChangeActorKind,
  present: IDowntime,
  fields: NewDowntimeUpdate,
): NewDowntimeUpdate {
  const lastTime = present.updates.at(-1)?.displayAt;
  const { displayAt } = fields;
  const isTooEarly = displayAt !== undefined && lastTime !== undefined && displayAt < lastTime;
  return maker === ChangeActorKind.clock && isTooEarly
    ? { ...fields, displayAt: lastTime }
    : fields;
}

/** @returns the update, with the usual sentence when it moves the downtime and its maker wrote none: one tap is enough. */
function withUsualText(update: IIncidentUpdate, from: IncidentState): IIncidentUpdate {
  if (update.body.trim() !== '' || update.state === from) return update;
  return { ...update, body: usualTexts.get(update.state) ?? '' };
}

/**
 * Puts the updates of a downtime in the order of their times.
 *
 * @param updates - its updates in their old order, a new one last.
 * @param atMs - the time now.
 * @param newTime - the time this change sets, if it sets one.
 * @returns the updates in order.
 * @throws {ChangeRefusedException} when the new time is still to come.
 */
export function orderDowntimeUpdates(
  updates: readonly IIncidentUpdate[],
  atMs: number,
  newTime: number | undefined,
): IIncidentUpdate[] {
  // Its updates begin when it is planned, long before it starts, so its start does not bound them.
  return orderIncidentUpdates({ startedAt: -Infinity, updates }, atMs, [newTime]);
}
