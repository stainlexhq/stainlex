import { publicEventStates } from '../constants/public-event-states.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate, IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';

/** A new update, and the state its incident was in just before it. */
interface INextUpdate {
  update: IIncidentUpdate;
  from: IncidentState;
}

/** The updates with one of them changed, and what stood there before. */
interface IEditedUpdates {
  updates: IIncidentUpdate[];
  replaced: Partial<IIncidentUpdateEdit>;
}

/**
 * Turns what a maker says of components into what an update holds (F50, SP-32).
 *
 * @param claimed - the components; of two entries for one, the last counts.
 * @param state - the state of the update.
 * @returns the components. `resolveIncidentTimeline` corrects what each was before; only for a past incident, whose first
 *   update resolves it, is this the status it had until then.
 */
export function toUpdateComponents(
  claimed: readonly IClaimedStatus[],
  state: IncidentState,
): IIncidentUpdateComponent[] {
  const { operational } = ComponentStatus;
  return [...new Map(claimed.map(({ id, status }) => [id, status]))].map(([id, status]) =>
    state === IncidentState.resolved
      ? { id, oldStatus: status, newStatus: operational, isSaid: true }
      : { id, oldStatus: operational, newStatus: status, isSaid: true },
  );
}

/**
 * Works out the update that a maker adds to an incident or a downtime (F50, SP-31, SP-53; design part 1 §5.4).
 *
 * @param incident - the incident as it is.
 * @param fields - what the maker says.
 * @param atMs - the time now.
 * @returns the update, and the state before it: that of the update it comes after, which is not the last one when it comes
 *   late.
 * @throws {ChangeRefusedException} when it would come before the first update, or resolves the incident and says that a
 *   component is still not well.
 */
export function describeNextUpdate(
  incident: IIncident,
  fields: IIncidentUpdateFields & Required<Pick<IIncidentUpdateFields, 'updateId'>>,
  atMs: number,
): INextUpdate {
  const isPublic = publicEventStates.includes(fields.state ?? incident.state);
  const earlier = incident.updates.filter((update) => update.isPublic === isPublic);
  const displayAt = fields.displayAt ?? resolveUsualTime(incident, earlier, atMs);
  const isPublished = publicEventStates.includes(incident.state);
  // What is public never goes back to the team alone, so there is no earlier update to look at.
  const from =
    isPublished && !isPublic ? incident.state : findStateBefore(incident, earlier, displayAt);
  const state = fields.state ?? from;
  const said = describeWhatIsSaid(incident, earlier.length === 0, { ...fields, state });
  const { updateId: id, isTellingWanted = true } = fields;
  const update = {
    ...{ id, displayAt, createdAt: atMs, editedAt: null, isPublic, isTellingWanted },
    ...said,
  };
  return { update, from };
}

/** @returns the state just before a moment; throws when the incident already had updates, and none before it. */
function findStateBefore(
  { state }: IIncident,
  earlier: readonly IIncidentUpdate[],
  displayAt: number,
): IncidentState {
  if (earlier.length === 0) return state;
  const previous = earlier.findLast((update) => update.displayAt <= displayAt);
  if (previous === undefined) throw new ChangeRefusedException(ChangeRefusal.timeOutOfOrder);
  return previous.state;
}

/** @returns the state, the text and the components of an update; when a draft is published, what it said is said too. */
function describeWhatIsSaid(
  incident: IIncident,
  isFirst: boolean,
  { state, message, components = [] }: IIncidentUpdateFields & Pick<IIncidentUpdate, 'state'>,
): Pick<IIncidentUpdate, 'state' | 'body' | 'components'> {
  if (!isFirst) {
    assertNoClaimWhenResolved(state, components);
    return { state, body: message ?? '', components: toUpdateComponents(components, state) };
  }
  // Not the text of a withdrawal, which was written for the team.
  const draftText = incident.updates.findLast(
    (update) => update.state === IncidentState.draft && update.body !== '',
  )?.body;
  return {
    state,
    body: message ?? draftText ?? '',
    components: toUpdateComponents([...incident.components, ...components], state),
  };
}

/**
 * Changes the text or the time of one update (F50, SP-33).
 *
 * @param updates - the incident's updates in their order.
 * @param updateId - the update.
 * @param edit - what is to change.
 * @param atMs - the time now, which the update then has as the time it was edited.
 * @returns the updates in the same order, and the old values of what the edit sets.
 * @throws {ChangeRefusedException} when there is no such update, or its new time is not between those of its neighbours.
 */
export function applyUpdateEdit(
  updates: readonly IIncidentUpdate[],
  updateId: string,
  edit: Partial<IIncidentUpdateEdit>,
  atMs: number,
): IEditedUpdates {
  const present = updates.find(({ id }) => id === updateId);
  if (present === undefined) throw new ChangeRefusedException(ChangeRefusal.updateMissing);
  const { message: body = present.body, displayAt = present.displayAt } = edit;
  const { isTellingWanted = present.isTellingWanted } = edit;
  const isMoved = displayAt !== present.displayAt;
  if (isMoved) assertKeepsPlace(updates, present, displayAt);
  const editedAt = isMoved || body !== present.body ? atMs : present.editedAt;
  return {
    updates: updates.map((update) =>
      update === present ? { ...present, body, displayAt, editedAt, isTellingWanted } : update,
    ),
    replaced: listReplaced(present, edit),
  };
}

/** @returns the old values of what an edit sets. */
function listReplaced(
  { body, displayAt, isTellingWanted }: IIncidentUpdate,
  edit: Partial<IIncidentUpdateEdit>,
): Partial<IIncidentUpdateEdit> {
  return {
    message: edit.message === undefined ? undefined : body,
    displayAt: edit.displayAt === undefined ? undefined : displayAt,
    isTellingWanted: edit.isTellingWanted === undefined ? undefined : isTellingWanted,
  };
}

/** @returns the time an update has when its maker names none. */
function resolveUsualTime(
  { state, startedAt, resolvedAt }: IIncident,
  earlier: readonly IIncidentUpdate[],
  atMs: number,
): number {
  // A withdrawn draft that is published was over when the checks passed, not now.
  if (state === IncidentState.withdrawn && earlier.length === 0) return resolvedAt ?? atMs;
  // The last update may come from a clock that is ahead of this one. The new one still comes after it.
  return Math.max(atMs, earlier.at(-1)?.displayAt ?? startedAt);
}

/** Refuses a time that would put an update before or after one of its neighbours, and so change what followed what. */
function assertKeepsPlace(
  updates: readonly IIncidentUpdate[],
  present: IIncidentUpdate,
  displayAt: number,
): void {
  const others = updates.filter(({ isPublic }) => isPublic === present.isPublic);
  const place = others.indexOf(present);
  const isAfterPrevious = (others[place - 1]?.displayAt ?? -Infinity) < displayAt;
  const isBeforeNext = displayAt < (others[place + 1]?.displayAt ?? Infinity);
  if (!isAfterPrevious || !isBeforeNext) {
    throw new ChangeRefusedException(ChangeRefusal.timeOutOfOrder);
  }
}

/** Refuses to say, while resolving an incident, that one of its components is still not well: its claims end. */
function assertNoClaimWhenResolved(state: IncidentState, claimed: readonly IClaimedStatus[]): void {
  const isStillClaimed = claimed.some(({ status }) => status !== ComponentStatus.operational);
  if (state === IncidentState.resolved && isStillClaimed) {
    throw new ChangeRefusedException(ChangeRefusal.claimAfterResolving);
  }
}
