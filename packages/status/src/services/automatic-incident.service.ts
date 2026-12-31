import { claimingStates } from '../constants/claiming-states.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { draftWords } from '../constants/draft-words.constant.js';
import { comingBackMs } from '../constants/incident-moves.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IDraftComponent, IDraftFacts, IDraftIncident } from '../interfaces/i-draft-facts.js';
import type { DraftStep, IDraftChange } from '../interfaces/i-draft-step.js';
import type { IUncoveredFailure } from '../interfaces/i-uncovered-failure.js';
import { joinNames } from './downtime-texts.function.js';
import type { DraftTextService } from './draft-text.service.js';
import { PageTimeService } from './page-time.service.js';

const { draft, investigating, resolved } = IncidentState;

/**
 * Decides what is published and resolved without a person (F50, design part 2 §6.6; appendix 2 §I): only for components
 * that somebody has switched to automatic, only while all that was written without the admin is taken in, and only while no
 * person has touched the incident.
 *
 * @remarks
 * Pure, like the rule about drafts: the same facts always give the same steps. Whatever it does not take on is left to that
 * rule, so a failure is never without a draft. Subscribers hear of an incident only when each of its components may tell them; of
 * what comes later in it, whoever heard of its beginning.
 */
export class AutomaticIncidentService {
  private readonly pageTime = new PageTimeService();

  /** @param texts - writes what readers get. */
  constructor(private readonly texts: DraftTextService) {}

  /**
   * Lists what is to be published, opened again or resolved now.
   *
   * @param facts - what is so now.
   * @param failures - the failures that nothing covers, the one that began first first.
   * @returns the steps, at most one for each incident; none before the catch-up.
   */
  listSteps(facts: IDraftFacts, failures: readonly IUncoveredFailure[]): DraftStep[] {
    if (!facts.isCaughtUp) return [];
    const own = failures.filter(({ component }) => this.isPublishing(facts, component));
    const returns = new Map<IDraftIncident, IDraftComponent[]>();
    const others = own.filter(({ component }) => {
      const incident = findReturning(facts, component);
      if (incident === undefined) return true;
      returns.set(incident, [...(returns.get(incident) ?? []), component]);
      return false;
    });
    return [
      ...facts.incidents
        .filter((incident) => this.isPublishable(facts, incident))
        .map((incident) => this.planPublishing(facts, incident)),
      ...facts.incidents.flatMap((incident) => this.planResolving(facts, incident) ?? []),
      ...[...returns].map(([incident, components]) => planReturn(facts, incident, components)),
      ...groupByStart(others).map((group) => this.planOpening(facts, group)),
    ];
  }

  /**
   * Tells whether a failure of a component is published now instead of waiting as a draft.
   *
   * @param facts - what is so now.
   * @param component - the component.
   * @returns whether it is.
   */
  isPublishing({ isCaughtUp }: IDraftFacts, component: IDraftComponent): boolean {
    return isCaughtUp && isFree(component);
  }

  /**
   * Tells whether a new draft is only there because of the catch-up, so that it is published by itself after it.
   *
   * @param facts - what is so now.
   * @param components - the components of the draft.
   * @returns whether it is.
   */
  isWaitingForCatchUp(
    { isCaughtUp }: IDraftFacts,
    components: readonly IDraftComponent[],
  ): boolean {
    return !isCaughtUp && components.every(isFree);
  }

  /**
   * Tells whether a draft has waited for the catch-up alone and is published now.
   *
   * @param facts - what is so now.
   * @param incident - the draft, or an incident.
   * @returns whether it is. While its checks pass again, but not for long, it waits: it is withdrawn if they go on so.
   */
  isPublishable(facts: IDraftFacts, incident: IDraftIncident): boolean {
    if (!facts.isCaughtUp || incident.state !== draft) return false;
    if (!incident.isAutomatic || !incident.isWaitingForCatchUp) return false;
    const components = listComponents(facts, incident);
    return components.every(isFree) && components.some(isFailing);
  }

  private planOpening(
    { nowMs, timeZone }: IDraftFacts,
    group: readonly IUncoveredFailure[],
  ): DraftStep {
    const components = group.map(({ component }) => component);
    return {
      incidentId: null,
      componentIds: components.map(({ componentId }) => componentId),
      countedDay: this.pageTime.toDay(nowMs, timeZone),
      fields: {
        ...{ state: investigating, components: components.map(toFailingStatus) },
        ...this.texts.describe(components.map(({ name }) => name)),
        startedAt: Math.min(...group.map(({ startMs }) => startMs)),
        isTellingWanted: components.every(({ isAutomaticTold }) => isAutomaticTold),
      },
    };
  }

  /** @returns the step that publishes a draft with what the checks say now. */
  private planPublishing(facts: IDraftFacts, incident: IDraftIncident): IDraftChange {
    const components = listComponents(facts, incident);
    const working = components.filter(({ state }) => state === SignalState.passing);
    const others = components.filter(({ state }) => state !== SignalState.passing);
    return {
      incidentId: incident.id,
      componentIds: components.map(({ componentId }) => componentId),
      countedDay: this.pageTime.toDay(facts.nowMs, facts.timeZone),
      fields: {
        state: investigating,
        components: [
          ...components.filter(isFailing).map(toFailingStatus),
          ...working.map(({ componentId: id }) => ({ id, status: ComponentStatus.operational })),
        ],
        message: draftWords.message(joinNames(others.map(({ name }) => name))),
        isTellingWanted: components.every(({ isAutomaticTold }) => isAutomaticTold),
      },
    };
  }

  /** @returns the step that resolves an incident; `null` unless it is still the monitor's and all of its checks pass. */
  private planResolving(facts: IDraftFacts, incident: IDraftIncident): IDraftChange | null {
    if (!incident.isAutomatic || !claimingStates.includes(incident.state)) return null;
    const components = listComponents(facts, incident);
    const isOver = components.every(
      ({ isAutomatic, state }) => isAutomatic && state === SignalState.passing,
    );
    // Nobody can say anything any more of an incident whose components have all left the page.
    if (!isOver || components.length === 0) return null;
    const { nowMs, timeZone } = facts;
    const starts = components.flatMap(({ passingSince }) => passingSince ?? []);
    const sinceMs = starts.length === 0 ? nowMs : Math.max(...starts);
    const names = joinNames(components.map(({ name }) => name));
    const time = this.pageTime.formatClockBeside(sinceMs, nowMs, timeZone);
    return {
      incidentId: incident.id,
      componentIds: components.map(({ componentId }) => componentId),
      fields: {
        state: resolved,
        message: draftWords.resolved(names, time),
        isTellingWanted: incident.isTellingWanted,
      },
    };
  }
}

/** @returns whether a component is on automatic and has not used up its incidents of the day. */
function isFree({ isAutomatic, automaticToday }: IDraftComponent): boolean {
  return isAutomatic && automaticToday < draftRules.automaticPerDay;
}

function isFailing({ state }: IDraftComponent): boolean {
  return state === SignalState.failing;
}

/** @returns the components of an incident that checks watch and that are on the page. */
function listComponents(
  { components }: IDraftFacts,
  incident: IDraftIncident,
): readonly IDraftComponent[] {
  const ids = new Set(incident.components.map(({ id }) => id));
  return components.filter(({ componentId }) => ids.has(componentId));
}

/** @returns the incident that a component comes back to: the last one that was resolved by itself in the last half hour. */
function findReturning(
  { incidents, nowMs }: IDraftFacts,
  { componentId }: IDraftComponent,
): IDraftIncident | undefined {
  return incidents.findLast(
    ({ state, isAutomatic, resolvedAt, components }) =>
      state === resolved &&
      isAutomatic &&
      nowMs - (resolvedAt ?? 0) <= comingBackMs &&
      components.some(({ id }) => id === componentId),
  );
}

/** @returns the step that opens an incident again: for whoever heard of it, unless a component of it may not tell any more. */
function planReturn(
  facts: IDraftFacts,
  incident: IDraftIncident,
  components: readonly IDraftComponent[],
): IDraftChange {
  const names = joinNames(components.map(({ name }) => name));
  return {
    incidentId: incident.id,
    componentIds: components.map(({ componentId }) => componentId),
    fields: {
      ...{ state: investigating, components: components.map(toFailingStatus) },
      message: draftWords.returned(names),
      isTellingWanted:
        incident.isTellingWanted &&
        listComponents(facts, incident).every(({ isAutomaticTold }) => isAutomaticTold),
    },
  };
}

/** @returns the failures in groups that are one event each: those that began close to the first of their group. */
function groupByStart(failures: readonly IUncoveredFailure[]): IUncoveredFailure[][] {
  const groups: IUncoveredFailure[][] = [];
  for (const failure of failures) {
    const last = groups.at(-1);
    const firstMs = last?.[0]?.startMs ?? -Infinity;
    if (last !== undefined && failure.startMs - firstMs <= draftRules.sameEventMs) {
      last.push(failure);
    } else groups.push([failure]);
  }
  return groups;
}

/** @returns how bad the checks say it is. */
function toFailingStatus({ componentId: id, status }: IDraftComponent): IClaimedStatus {
  return { id, status: status ?? ComponentStatus.partialOutage };
}
