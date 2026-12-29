import type { IDowntimeSteps } from './i-downtime-steps.js';
import type { IDowntimeWindow } from './i-downtime-window.js';
import type { IIncident } from './i-incident.js';

/**
 * A planned downtime with its timeline (F50, appendix §A, table `incident`). As in Statuspage it is an incident with a
 * window.
 *
 * @remarks
 * `startedAt` is when it began, and the planned start until then. `monitoringAt` is when its work was done and the
 * checking began, and `resolvedAt` when it was completed or cancelled. A component it does not show as "under maintenance",
 * because that step is off, has the status `operational` in `components`.
 */
export interface IDowntime extends IIncident, IDowntimeWindow {
  /** What happens by itself. */
  steps: IDowntimeSteps;
}
