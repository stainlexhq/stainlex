import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';

/** The text for a page with one component, which follows that component. */
const statusOfOnlyComponent: Record<ComponentStatus, OverallStatus> = {
  [ComponentStatus.operational]: OverallStatus.allSystemsOperational,
  [ComponentStatus.underMaintenance]: OverallStatus.serviceUnderMaintenance,
  [ComponentStatus.degradedPerformance]: OverallStatus.partiallyDegradedService,
  [ComponentStatus.partialOutage]: OverallStatus.partialSystemOutage,
  [ComponentStatus.majorOutage]: OverallStatus.majorSystemOutage,
};

/** The rules for several components in the documented order: the first that holds for all, or for any, decides. */
const rulesInOrder: ReadonlyArray<readonly ['all' | 'any', ComponentStatus, OverallStatus]> = [
  ['all', ComponentStatus.operational, OverallStatus.allSystemsOperational],
  ['all', ComponentStatus.majorOutage, OverallStatus.majorSystemOutage],
  ['all', ComponentStatus.partialOutage, OverallStatus.partialSystemOutage],
  ['any', ComponentStatus.majorOutage, OverallStatus.partialSystemOutage],
  ['any', ComponentStatus.partialOutage, OverallStatus.minorServiceOutage],
  ['all', ComponentStatus.degradedPerformance, OverallStatus.degradedSystemService],
  ['any', ComponentStatus.degradedPerformance, OverallStatus.partiallyDegradedService],
  ['any', ComponentStatus.underMaintenance, OverallStatus.serviceUnderMaintenance],
];

/**
 * Works out the page's overall status from its components, by Statuspage's rules (F50, SP-20).
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/, retrieved
 * 2026-12-28, in raw 15 §2.2; the text under maintenance is the one that was seen (raw 18 §2). It cannot be set by hand, there
 * as here. What Statuspage shows for a page that has an open incident and no component is not documented (UNCONFIRMED); here
 * such a page is "All Systems Operational" too.
 */
export class OverallStatusService {
  /**
   * Applies the rules.
   *
   * @param shownStatuses - the shown status of every component on the page, archived ones left out.
   * @returns the overall status.
   */
  resolveOverallStatus(shownStatuses: readonly ComponentStatus[]): OverallStatus {
    const [firstStatus] = shownStatuses;
    if (firstStatus === undefined) return OverallStatus.allSystemsOperational;
    if (shownStatuses.length === 1) return statusOfOnlyComponent[firstStatus];
    const rule = rulesInOrder.find(([quantity, status]) =>
      quantity === 'all'
        ? shownStatuses.every((shown) => shown === status)
        : shownStatuses.includes(status),
    );
    return rule?.[2] ?? OverallStatus.allSystemsOperational;
  }
}
