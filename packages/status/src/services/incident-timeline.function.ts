import { claimingStates } from '../constants/claiming-states.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IIncidentTimeline } from '../interfaces/i-incident-timeline.js';
import type { IIncidentUpdate, IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';

/** What an incident says of its components, by id. */
type Statuses = ReadonlyMap<string, ComponentStatus>;

/** What was claimed from a moment on. */
interface IClaimedSince {
  sinceMs: number;
  statuses: Statuses;
}

/** What a run through the updates finds. */
interface IReplay {
  /** What was claimed from the start of the trouble, and from each update on. */
  steps: readonly IClaimedSince[];
  /** The last word on each component. */
  statuses: Statuses;
  /** The last word on each while one of them did not work; the last word of all if none ever failed. */
  troubled: Statuses;
}

const nothingClaimed: Statuses = new Map();

/**
 * Works out where an incident stands, and what it claimed when, from its updates (F50, design part 1 §4.3 and §5.4).
 *
 * @remarks
 * Everything is worked out from the whole timeline each time, so an update that comes late, or whose time is corrected,
 * needs no rule of its own. What the first public update claims counts from the start of the trouble. An update changes
 * only what it says about a component; a resolved incident claims nothing, and one that is reopened claims what it did.
 *
 * @param startedAt - when the trouble began.
 * @param updates - its updates, in the order of their times.
 * @returns what follows from them. The updates are the same, with the old status of each component as it now is.
 */
export function resolveIncidentTimeline(
  startedAt: number,
  updates: readonly IIncidentUpdate[],
): IIncidentTimeline {
  const publicUpdates = updates.filter(({ isPublic }) => isPublic);
  // Until it is public it claims nothing, but it already says which components it is about.
  const deciding = publicUpdates.length > 0 ? publicUpdates : updates;
  const { steps, statuses, troubled } = replayUpdates(startedAt, deciding);
  const corrected = new Map(
    publicUpdates.map((update, place) => {
      const [before, after] = [steps[place], steps[place + 1]];
      return [update.id, withOldStatuses(update, before?.statuses, after?.statuses)];
    }),
  );
  return {
    ...resolveStanding(deciding),
    components: [...statuses].map(([id, status]) => ({ id, status })),
    updates: updates.map((update) => corrected.get(update.id) ?? update),
    claims: [...statuses.keys()].flatMap((componentId) => toClaims(componentId, steps)),
    troubledStatuses: [...troubled.values()],
  };
}

/** Goes through the updates that decide, and notes what was claimed before the first one and after each. */
function replayUpdates(startedAt: number, updates: readonly IIncidentUpdate[]): IReplay {
  const [first] = updates;
  // A past incident: its first update resolves it, and says what it claimed until then.
  const isPast = first?.state === IncidentState.resolved;
  const pastStatuses = isPast ? first.components : [];
  const statuses = new Map(pastStatuses.map(({ id, oldStatus }) => [id, oldStatus]));
  const steps: IClaimedSince[] = [{ sinceMs: startedAt, statuses: new Map(statuses) }];
  let troubled: Statuses = new Map(statuses);
  for (const update of updates) {
    const isFromStart = update === first && !isPast;
    if (update.state !== IncidentState.resolved) applySaid(statuses, update);
    troubled = resolveTroubled(troubled, statuses);
    steps.push({
      sinceMs: isFromStart ? startedAt : update.displayAt,
      statuses: isClaiming(update) ? new Map(statuses) : nothingClaimed,
    });
  }
  return { steps, statuses, troubled };
}

/** @returns what was said last while a component did not work; what is said now, as long as none ever failed. */
function resolveTroubled(before: Statuses, now: Statuses): Statuses {
  return isTroubled(now) || !isTroubled(before) ? new Map(now) : before;
}

/** @returns whether a component is said not to work as it should. */
function isTroubled(statuses: Statuses): boolean {
  return [...statuses.values()].some((status) => status !== ComponentStatus.operational);
}

/** Puts what an update says over what was said before. */
function applySaid(statuses: Map<string, ComponentStatus>, update: IIncidentUpdate): void {
  for (const { id, newStatus } of listSaid(update)) statuses.set(id, newStatus);
}

/** @returns whether the incident claims something from this update on. */
function isClaiming({ state }: IIncidentUpdate): boolean {
  return claimingStates.includes(state);
}

/** @returns the components the maker of an update named. */
function listSaid({ components }: IIncidentUpdate): IIncidentUpdateComponent[] {
  return components.filter(({ isSaid }) => isSaid);
}

/** @returns the update with the components it speaks of, and what was claimed for each before and after it. */
function withOldStatuses(
  update: IIncidentUpdate,
  before: Statuses = nothingClaimed,
  after: Statuses = nothingClaimed,
): IIncidentUpdate {
  // One that resolves the incident speaks of all it claimed, and one that reopens it of all it claims again.
  const isWholeChange = (before.size === 0) !== (after.size === 0);
  const saidIds = new Set(listSaid(update).map(({ id }) => id));
  const spokenOf = isWholeChange ? [...before.keys(), ...after.keys()] : [...saidIds];
  const components = spokenOf.map((id) => ({
    id,
    oldStatus: before.get(id) ?? ComponentStatus.operational,
    newStatus: after.get(id) ?? ComponentStatus.operational,
    isSaid: saidIds.has(id),
  }));
  return { ...update, components };
}

/** @returns the state and the times that follow from the updates that decide them. */
function resolveStanding(
  updates: readonly IIncidentUpdate[],
): Pick<IIncidentTimeline, 'state' | 'isBackfilled' | 'monitoringAt' | 'resolvedAt'> {
  const endStates = [IncidentState.resolved, IncidentState.withdrawn];
  const state = updates.at(-1)?.state ?? IncidentState.draft;
  const watched = updates.findLast(isEntering(updates, IncidentState.monitoring));
  const ended = endStates.includes(state) ? updates.findLast(isEntering(updates, state)) : null;
  return {
    state,
    isBackfilled: updates.every((update) => update.state === IncidentState.resolved),
    monitoringAt: watched?.displayAt ?? null,
    resolvedAt: ended?.displayAt ?? null,
  };
}

/** @returns whether an update is one that brought its incident into a state, and not one that left it there. */
function isEntering(
  updates: readonly IIncidentUpdate[],
  state: IncidentState,
): (update: IIncidentUpdate, place: number) => boolean {
  return (update, place) => update.state === state && updates[place - 1]?.state !== state;
}

/** @returns the claims for one component: a new one each time what is claimed for it changes. */
function toClaims(componentId: string, steps: readonly IClaimedSince[]): IComponentClaim[] {
  const claims: IComponentClaim[] = [];
  // Of several updates at one moment, only the last one counts.
  const lasting = steps.filter(({ sinceMs }, place) => steps[place + 1]?.sinceMs !== sinceMs);
  for (const { sinceMs, statuses } of lasting) {
    const status = statuses.get(componentId);
    const last = claims.at(-1);
    const isOpen = last?.endedAt === null;
    if (isOpen && last.status === status) continue;
    if (isOpen) last.endedAt = sinceMs;
    if (status !== undefined)
      claims.push({ componentId, status, startedAt: sinceMs, endedAt: null });
  }
  return claims;
}
