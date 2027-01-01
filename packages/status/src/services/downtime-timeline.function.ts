import { claimingStates } from '../constants/claiming-states.constant.js';
import { finalDowntimeStates } from '../constants/downtime-moves.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';
import type { IDowntimeTimeline } from '../interfaces/i-downtime-timeline.js';
import type { IIncidentUpdate, IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';

const { operational, underMaintenance } = ComponentStatus;

/** The updates and the moments that decide what a downtime claims; `null` for what has not happened. */
interface ITurningPoints {
  start: IIncidentUpdate | null;
  end: IIncidentUpdate | null;
  begunAt: number | null;
  endedAt: number | null;
  /** Whether the end changes what the components show. */
  isReleasing: boolean;
}

/**
 * Works out where a planned downtime stands, and what it claimed when, from its updates (F50, design part 1 §4.3, appendix
 * 2 §I).
 *
 * @remarks
 * An incident's updates say which components fail. A downtime's components are its own and settled when it begins, so one
 * claim for each, from the beginning to the end, is all there is.
 *
 * @param downtime - the downtime with its new fields, and its updates in the order of their times.
 * @returns what follows from them.
 */
export function resolveDowntimeTimeline(downtime: IDowntime): IDowntimeTimeline {
  const { updates, components, scheduledFor } = downtime;
  const points = findTurningPoints(downtime);
  const { begunAt, endedAt } = points;
  const claimedIds = components.flatMap(({ id, status }) =>
    status === underMaintenance ? [id] : [],
  );
  const watched = updates.find(({ state }) => state === IncidentState.verifying);
  const state = updates.at(-1)?.state ?? IncidentState.scheduled;
  return {
    state,
    isBackfilled: updates[0]?.state === IncidentState.completed,
    startedAt: begunAt ?? scheduledFor,
    monitoringAt: watched?.displayAt ?? null,
    resolvedAt: endedAt,
    updates: updates.map((update) => ({
      ...update,
      components: listComponentChanges(update, points, claimedIds),
    })),
    steps: resolveDoneSteps(
      downtime.steps,
      begunAt,
      state === IncidentState.completed ? endedAt : null,
    ),
    claims: toClaims(claimedIds, begunAt, endedAt),
  };
}

/** Finds the updates that began and ended a downtime, and when that was. */
function findTurningPoints({ updates, scheduledFor, steps }: IDowntime): ITurningPoints {
  const start = updates.find(({ state }) => claimingStates.includes(state)) ?? null;
  const end = updates.find(({ state }) => finalDowntimeStates.includes(state)) ?? null;
  return {
    start,
    end,
    begunAt: findBegunTime(updates[0], start, scheduledFor),
    endedAt: end?.displayAt ?? null,
    isReleasing: steps.release.isOn || end?.state === IncidentState.cancelled,
  };
}

/** @returns when a downtime began; `null` when it has not. */
function findBegunTime(
  first: IIncidentUpdate | undefined,
  start: IIncidentUpdate | null,
  scheduledFor: number,
): number | null {
  if (first === undefined || first.state === IncidentState.scheduled) {
    return start?.displayAt ?? null;
  }
  // It was running, or over, when it was put on the page: it began as planned, or with that update if that is earlier.
  return Math.min(scheduledFor, first.displayAt);
}

/** @returns what an update changed for the components: only the one that begins a downtime and the one that ends it do. */
function listComponentChanges(
  update: IIncidentUpdate,
  { start, end, begunAt, isReleasing }: ITurningPoints,
  claimedIds: readonly string[],
): IIncidentUpdateComponent[] {
  const toChanges = (
    oldStatus: ComponentStatus,
    newStatus: ComponentStatus,
  ): IIncidentUpdateComponent[] =>
    claimedIds.map((id) => ({ id, oldStatus, newStatus, isSaid: false }));
  if (update === start) return toChanges(operational, underMaintenance);
  if (update === end && begunAt !== null && isReleasing)
    return toChanges(underMaintenance, operational);
  return [];
}

/** @returns the steps with when each was done. */
function resolveDoneSteps(
  { start, claim, end, release, telling }: IDowntimeSteps,
  begunAt: number | null,
  completedAt: number | null,
): IDowntimeSteps {
  return {
    start: { ...start, doneAt: begunAt },
    claim: { ...claim, doneAt: claim.isOn ? begunAt : null },
    end: { ...end, doneAt: completedAt },
    release: { ...release, doneAt: release.isOn ? completedAt : null },
    telling,
  };
}

/** @returns one claim for each component; none for a downtime that has not begun, or took no time. */
function toClaims(
  claimedIds: readonly string[],
  begunAt: number | null,
  endedAt: number | null,
): IComponentClaim[] {
  if (begunAt === null || begunAt === endedAt) return [];
  return claimedIds.map((componentId) => ({
    ...{ componentId, status: underMaintenance, startedAt: begunAt, endedAt },
  }));
}
