import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import type { ApiV2Indicator } from '../interfaces/i-api-v2-status.js';

/**
 * The `indicator` of each overall status in `/api/v2` (F50, task 1766).
 *
 * @remarks
 * Source: https://metastatuspage.com/api, in raw 15 §2.2 and §9.2, retrieved 2026-12-28. Its examples give "All Systems
 * Operational" as `none`, "Partial System Outage" as `major` and "Major System Outage" as `critical`. The rest of the map
 * is not documented.
 */
export const apiV2Indicators: Record<OverallStatus, ApiV2Indicator> = {
  [OverallStatus.allSystemsOperational]: IncidentImpact.none,
  [OverallStatus.partialSystemOutage]: IncidentImpact.major,
  [OverallStatus.majorSystemOutage]: IncidentImpact.critical,
  // UNCONFIRMED: `minor` for these three, the only value between `none` and `major`.
  [OverallStatus.minorServiceOutage]: IncidentImpact.minor,
  [OverallStatus.degradedSystemService]: IncidentImpact.minor,
  [OverallStatus.partiallyDegradedService]: IncidentImpact.minor,
  // UNCONFIRMED: what Statuspage returns under maintenance is not documented.
  [OverallStatus.systemUnderMaintenance]: IncidentImpact.none,
  [OverallStatus.serviceUnderMaintenance]: IncidentImpact.none,
};
