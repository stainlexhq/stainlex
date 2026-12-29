import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { OverallStatus } from '../enums/overall-status.enum.js';

/** How bad the page's status is: the impacts of an incident, but for `maintenance` (raw 15 §2.2). */
export type ApiV2Indicator = Exclude<IncidentImpact, IncidentImpact.maintenance>;

/** The `status` of `summary.json` and `status.json`, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Status {
  /** How bad it is. */
  indicator: ApiV2Indicator;
  /** The same in Statuspage's words. */
  description: OverallStatus;
}
