import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { OverallStatus } from '../enums/overall-status.enum.js';

/** The `status` of `summary.json` and `status.json`, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Status {
  /** How bad it is, in the words for the impact of an incident (raw 15 §2.2, raw 18 §2). */
  indicator: IncidentImpact;
  /** The same in Statuspage's words. */
  description: OverallStatus;
}
