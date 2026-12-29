import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { comingBackMs } from '../constants/incident-moves.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IDraftComponent, IDraftFacts, IDraftIncident } from '../interfaces/i-draft-facts.js';
import type { DraftStep, IDraftChange } from '../interfaces/i-draft-step.js';
import type { IUncoveredFailure } from '../interfaces/i-uncovered-failure.js';
import type { AutomaticIncidentService } from './automatic-incident.service.js';
import type { DraftCoverService } from './draft-cover.service.js';
import type { DraftTextService } from './draft-text.service.js';

const { operational, partialOutage } = ComponentStatus;

/** A draft as it is to be. */
interface IPlannedDraft {
  /** The draft as it is; `null` for a new one. */
  incident: IDraftIncident | null;
  /** Whether it was withdrawn and comes back now. */
  isReturning: boolean;
  /** When it began. */
  startedAt: number;
  /** When the failures began that are its reason now; what begins close to this joins it. */
  sinceMs: number;
  /** What it is to say of each component. */
  statuses: Map<string, ComponentStatus>;
}

/**
 * Decides what becomes of the monitor's drafts (F50, design part 2 §6.4 and §6.5; appendix 2 §I, "what follows from a
 * state").
 *
 * @remarks
 * Pure, and it looks at states only: the same facts always give the same steps, and after a step has been taken they ask for
 * nothing more. It never touches a draft that a person has changed. What readers see is up to {@link AutomaticIncidentService}, which
 * goes first.
 */
export class DraftRuleService {
  /**
   * @param covers - finds the failures that need a draft.
   * @param texts - writes the drafts.
   * @param automatic - decides what is published without a person.
   */
  constructor(
    private readonly covers: DraftCoverService,
    private readonly texts: DraftTextService,
    private readonly automatic: AutomaticIncidentService,
  ) {}

  /**
   * Lists what is to be done now.
   *
   * @param facts - what is so now.
   * @returns the steps, at most one for each draft.
   */
  listSteps(facts: IDraftFacts): DraftStep[] {
    const plans = facts.incidents
      .filter(({ state, isAutomatic }) => state === IncidentState.draft && isAutomatic)
      .filter((incident) => !this.automatic.isPublishable(facts, incident))
      .map((incident) => planPresent(incident, facts));
    const uncovered = this.covers.listUncovered(facts);
    const failures = uncovered.filter(
      ({ component }) => !this.automatic.isPublishing(facts, component),
    );
    // What comes back goes first, so that whatever fails with it finds its draft.
    const others = failures.filter((failure) => !placeReturning(failure, plans, facts));
    for (const failure of others) placeFailure(failure, plans);
    return [
      ...this.automatic.listSteps(facts, uncovered),
      ...plans.flatMap((plan) => this.toStep(plan, facts) ?? []),
    ];
  }

  /** @returns what makes a draft what it is to be; `null` when it is so already. */
  private toStep(plan: IPlannedDraft, facts: IDraftFacts): DraftStep | null {
    const known = facts.components.filter(({ componentId }) => plan.statuses.has(componentId));
    // Nobody can say anything any more of a draft whose components have all left the page.
    if (known.length === 0) return null;
    for (const component of known) refreshStatus(plan.statuses, component);
    const { incident } = plan;
    if (incident === null) return this.planOpening(plan, known, facts);
    return known.some(({ componentId }) => isTroubled(plan, componentId))
      ? this.planChange(plan, incident, known)
      : planWithdrawal(incident, known, facts.nowMs);
  }

  private planOpening(
    plan: IPlannedDraft,
    known: readonly IDraftComponent[],
    facts: IDraftFacts,
  ): DraftStep {
    const componentIds = known.map(({ componentId }) => componentId);
    const { startedAt } = plan;
    const fields = {
      ...{ state: IncidentState.draft, components: listStatuses(plan, componentIds) },
      ...{ ...this.describe(plan, known), startedAt, displayAt: startedAt },
    };
    const isWaitingForCatchUp = this.automatic.isWaitingForCatchUp(facts, known);
    return { incidentId: null, componentIds, isWaitingForCatchUp, fields };
  }

  /** @returns the step that says what is new; `null` when nothing is. */
  private planChange(
    plan: IPlannedDraft,
    incident: IDraftIncident,
    known: readonly IDraftComponent[],
  ): DraftStep | null {
    const componentIds = known.map(({ componentId }) => componentId);
    const components = listStatuses(plan, componentIds).filter(isNewsTo(incident));
    const isStartEarlier = plan.startedAt < incident.startedAt;
    if (!plan.isReturning && !isStartEarlier && components.length === 0) return null;
    const fields = {
      ...{ state: IncidentState.draft, components, ...this.describe(plan, known) },
      ...(isStartEarlier ? { startedAt: plan.startedAt } : {}),
    };
    return { incidentId: incident.id, componentIds, fields };
  }

  /** @returns the title and the text, with the components that do not work. */
  private describe(
    plan: IPlannedDraft,
    known: readonly IDraftComponent[],
  ): ReturnType<DraftTextService['describe']> {
    const troubled = known.filter(({ componentId }) => isTroubled(plan, componentId));
    return this.texts.describe(troubled.map(({ name }) => name));
  }
}

/** @returns a draft that is there, to begin with as it is. */
function planPresent(incident: IDraftIncident, { components }: IDraftFacts): IPlannedDraft {
  const statuses = new Map(incident.components.map(({ id, status }) => [id, status]));
  const { startedAt, isReturned } = incident;
  // Once it came back, its first failure is long ago.
  const starts = components
    .filter(({ componentId, state }) => statuses.has(componentId) && state !== SignalState.passing)
    .flatMap(({ failingSince }) => (failingSince === null ? [] : [failingSince]));
  const sinceMs = isReturned && starts.length > 0 ? Math.min(...starts) : startedAt;
  return { incident, isReturning: false, startedAt, sinceMs, statuses };
}

/** Puts a failure into the draft it comes back to: one that names it and was withdrawn in the last half hour. */
function placeReturning(
  { component, startMs }: IUncoveredFailure,
  plans: IPlannedDraft[],
  facts: IDraftFacts,
): boolean {
  const { componentId } = component;
  const plan =
    plans.find(({ statuses }) => statuses.has(componentId)) ??
    planReturn(componentId, facts, startMs);
  if (plan === null) return false;
  if (!plans.includes(plan)) plans.push(plan);
  addFailure(plan, component, startMs);
  return true;
}

/** Puts a failure into a draft that began close to it, or into a new one. */
function placeFailure({ component, startMs }: IUncoveredFailure, plans: IPlannedDraft[]): void {
  const present = findClosest(plans, startMs);
  const plan = present ?? {
    ...{ incident: null, isReturning: false, startedAt: startMs, sinceMs: startMs },
    statuses: new Map<string, ComponentStatus>(),
  };
  if (present === undefined) plans.push(plan);
  addFailure(plan, component, startMs);
}

function addFailure(
  plan: IPlannedDraft,
  { componentId, status }: IDraftComponent,
  startMs: number,
): void {
  plan.statuses.set(componentId, status ?? partialOutage);
  plan.startedAt = Math.min(plan.startedAt, startMs);
}

/** @returns the draft that a component comes back to; `null` when there is none. */
function planReturn(
  componentId: string,
  facts: IDraftFacts,
  sinceMs: number,
): IPlannedDraft | null {
  const incident = facts.incidents.findLast(
    ({ state, isAutomatic, resolvedAt, components }) =>
      state === IncidentState.withdrawn &&
      isAutomatic &&
      facts.nowMs - (resolvedAt ?? 0) <= comingBackMs &&
      components.some(({ id }) => id === componentId),
  );
  if (incident === undefined) return null;
  // It was withdrawn because all of them worked, so what it said of the others is over.
  const statuses = new Map(incident.components.map(({ id }) => [id, operational]));
  return { ...planPresent(incident, facts), isReturning: true, sinceMs, statuses };
}

/** @returns the draft whose failures began closest to a moment, the older one of two; `undefined` when none is close enough to be one event. */
function findClosest(plans: readonly IPlannedDraft[], startMs: number): IPlannedDraft | undefined {
  const toDistance = ({ sinceMs }: IPlannedDraft): number => Math.abs(sinceMs - startMs);
  const [closest] = plans
    .toSorted((left, right) => left.startedAt - right.startedAt)
    .sort((left, right) => toDistance(left) - toDistance(right));
  return closest !== undefined && toDistance(closest) <= draftRules.sameEventMs
    ? closest
    : undefined;
}

/** Notes what a component's checks say now. While they fail it only gets worse, so that a draft does not flicker. */
function refreshStatus(
  statuses: Map<string, ComponentStatus>,
  { componentId, state, status }: IDraftComponent,
): void {
  if (state === SignalState.passing) statuses.set(componentId, operational);
  if (state !== SignalState.failing) return;
  const both = [statuses.get(componentId), status ?? partialOutage];
  const worst = componentStatusesFromWorst.find((candidate) => both.includes(candidate));
  statuses.set(componentId, worst ?? partialOutage);
}

/** @returns whether a draft says that a component does not work. */
function isTroubled({ statuses }: IPlannedDraft, componentId: string): boolean {
  return statuses.get(componentId) !== operational;
}

/** @returns what a draft says of some components, in their order. */
function listStatuses({ statuses }: IPlannedDraft, ids: readonly string[]): IClaimedStatus[] {
  return ids.map((id) => ({ id, status: statuses.get(id) ?? operational }));
}

/** @returns what tells whether a draft does not say this of a component yet. */
function isNewsTo({ components }: IDraftIncident): (claimed: IClaimedStatus) => boolean {
  const present = new Map(components.map(({ id, status }) => [id, status]));
  return ({ id, status }) => present.get(id) !== status;
}

/**
 * @returns the step that withdraws a draft. It has the time at which the last component began to work, because that is when
 *   the incident ended if somebody publishes it as a past one.
 */
function planWithdrawal(
  { id, lastUpdateAt }: IDraftIncident,
  known: readonly IDraftComponent[],
  nowMs: number,
): IDraftChange {
  const recoveries = known.flatMap(({ passingSince }) => passingSince ?? []);
  const endedAt = Math.max(lastUpdateAt, ...(recoveries.length === 0 ? [nowMs] : recoveries));
  const time = endedAt < nowMs ? { displayAt: endedAt } : {};
  return {
    incidentId: id,
    componentIds: known.map(({ componentId }) => componentId),
    fields: { state: IncidentState.withdrawn, ...time },
  };
}
