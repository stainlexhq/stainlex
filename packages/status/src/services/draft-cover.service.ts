import { claimingStates } from '../constants/claiming-states.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type {
  IDowntimeCover,
  IDraftComponent,
  IDraftFacts,
  IDraftIncident,
} from '../interfaces/i-draft-facts.js';
import type { ISignalLink } from '../interfaces/i-signal-link.js';
import type { IUncoveredFailure } from '../interfaces/i-uncovered-failure.js';

/** The states of an incident in which it covers its components. */
const coveringStates: readonly IncidentState[] = [IncidentState.draft, ...claimingStates];

/**
 * Finds the failures that need a draft (F50, design part 2 §6.4): those that no incident names, no downtime explains and no
 * person has waved away.
 *
 * @remarks
 * Pure. It goes by what is so now and never by what has just changed, so a minute without a look changes nothing.
 */
export class DraftCoverService {
  /**
   * Lists the components that fail and are not covered.
   *
   * @param facts - what is so now.
   * @returns the failures, the one that began first first.
   */
  listUncovered(facts: IDraftFacts): IUncoveredFailure[] {
    return facts.components
      .filter(({ state, isDismissed }) => state === SignalState.failing && !isDismissed)
      .filter(({ componentId }) => !facts.incidents.some(isCovering(componentId)))
      .filter(
        ({ componentId }) => !this.listDowntimes(facts, componentId).some(isExplaining(facts)),
      )
      .map((component) => ({ component, startMs: this.findStart(facts, component) }))
      .sort((left, right) => left.startMs - right.startMs);
  }

  /**
   * Lists the components that fail under an incident their signal does not belong to yet, such as one that a person
   * reported before the checks had confirmed it.
   *
   * @param facts - what is so now.
   * @returns the incident of each.
   */
  listNewLinks(facts: IDraftFacts): ISignalLink[] {
    return facts.components
      .filter(({ state }) => state === SignalState.failing)
      .flatMap(({ componentId, incidentId }) => {
        const own = facts.incidents.filter(isCovering(componentId));
        const [first] = own;
        const isLinked = own.some(({ id }) => id === incidentId);
        return first === undefined || isLinked ? [] : [{ componentId, incidentId: first.id }];
      });
  }

  /** When a failure began that counts now: what was before the end of downtime or of the last incident belongs to that. */
  private findStart(facts: IDraftFacts, component: IDraftComponent): number {
    const { nowMs } = facts;
    const { componentId, failingSince, lastResolvedAt } = component;
    const ends = this.listDowntimes(facts, componentId).map(({ endsAt }) => endsAt ?? 0);
    return Math.min(nowMs, Math.max(failingSince ?? nowMs, lastResolvedAt ?? 0, ...ends));
  }

  private listDowntimes({ downtimes }: IDraftFacts, componentId: string): IDowntimeCover[] {
    return downtimes.filter((downtime) => downtime.componentId === componentId);
  }
}

/** @returns what tells whether an incident is open, or a draft waits, and names a component. */
function isCovering(componentId: string): (incident: IDraftIncident) => boolean {
  return ({ state, components }) =>
    coveringStates.includes(state) && components.some(({ id }) => id === componentId);
}

/** @returns what tells whether downtime explains a failure now: while it lasts, and for a short while after. */
function isExplaining({ nowMs }: IDraftFacts): (downtime: IDowntimeCover) => boolean {
  return ({ startedAt, endsAt }) =>
    startedAt <= nowMs && (endsAt === null || nowMs < endsAt + draftRules.afterDowntimeMs);
}
