import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';

/** The rules in the documented order: the first that holds for all components, or for any, decides. */
const rulesInOrder: ReadonlyArray<readonly ['all' | 'any', ComponentStatus, IncidentImpact]> = [
  ['all', ComponentStatus.operational, IncidentImpact.none],
  ['all', ComponentStatus.majorOutage, IncidentImpact.critical],
  ['all', ComponentStatus.partialOutage, IncidentImpact.major],
  ['any', ComponentStatus.majorOutage, IncidentImpact.major],
  ['any', ComponentStatus.partialOutage, IncidentImpact.minor],
  ['any', ComponentStatus.degradedPerformance, IncidentImpact.minor],
  ['any', ComponentStatus.underMaintenance, IncidentImpact.maintenance],
];

/** The impacts, the mildest first. */
const impactsFromMildest: readonly IncidentImpact[] = [
  IncidentImpact.none,
  IncidentImpact.maintenance,
  IncidentImpact.minor,
  IncidentImpact.major,
  IncidentImpact.critical,
];

/**
 * Works out how bad an incident is from its own components, by Statuspage's rules (F50, SP-36).
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/, retrieved
 * 2026-12-28, in raw 15 §3.2. A person can say otherwise, which the incident keeps beside it (`impactOverride`, SP-37).
 */
export class IncidentImpactService {
  /**
   * Applies the rules.
   *
   * @param claimedStatuses - what the incident says of each of its components, and of no other. After it is resolved, what
   *   it said last.
   * @returns the impact; `none` without a component.
   */
  resolveImpact(claimedStatuses: readonly ComponentStatus[]): IncidentImpact {
    const rule = rulesInOrder.find(([quantity, status]) =>
      quantity === 'all'
        ? claimedStatuses.every((claimed) => claimed === status)
        : claimedStatuses.includes(status),
    );
    return rule?.[2] ?? IncidentImpact.none;
  }

  /**
   * Works out the impact of an incident from all it said.
   *
   * @remarks
   * While it is open, readers want to know how bad it is now. Once it is over, or all its components work again, the
   * history has to say how bad it was. What Statuspage does then is UNCONFIRMED.
   *
   * @param saidStatuses - what it said of all its components, from its start and after each update.
   * @param isOver - whether it is resolved.
   * @returns the present impact of an open incident, and else the worst it had.
   */
  resolveIncidentImpact(
    saidStatuses: ReadonlyArray<readonly ComponentStatus[]>,
    isOver: boolean,
  ): IncidentImpact {
    const impacts = saidStatuses.map((statuses) => this.resolveImpact(statuses));
    const present = impacts.at(-1) ?? IncidentImpact.none;
    if (!isOver && present !== IncidentImpact.none) return present;
    return impactsFromMildest.findLast((impact) => impacts.includes(impact)) ?? present;
  }
}
