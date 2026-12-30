import { ComponentStatus } from '../enums/component-status.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';

/**
 * As which component status each state counts in the overall status of a hub (F50, hub design H3.3). What is not known counts as
 * trouble: a page that shows it may never say that all is well.
 */
export const linkedPageComponentStatuses: Readonly<Record<LinkedPageState, ComponentStatus>> = {
  [LinkedPageState.operational]: ComponentStatus.operational,
  [LinkedPageState.openIncident]: ComponentStatus.degradedPerformance,
  [LinkedPageState.degraded]: ComponentStatus.degradedPerformance,
  [LinkedPageState.partialOutage]: ComponentStatus.partialOutage,
  [LinkedPageState.majorOutage]: ComponentStatus.majorOutage,
  [LinkedPageState.underMaintenance]: ComponentStatus.underMaintenance,
  [LinkedPageState.unknown]: ComponentStatus.degradedPerformance,
};
