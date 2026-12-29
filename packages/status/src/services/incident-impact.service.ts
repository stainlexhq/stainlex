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
}
