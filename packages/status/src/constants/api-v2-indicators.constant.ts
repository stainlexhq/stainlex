import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';

/**
 * The `indicator` of each overall status in `/api/v2` (F50, task 1766).
 *
 * @remarks
 * Source: https://metastatuspage.com/api, in raw 15 §2.2 and §9.2, retrieved 2026-12-28. Its examples give "All Systems
 * Operational" as `none`, "Partial System Outage" as `major` and "Major System Outage" as `critical`. The rest is not
 * documented; what is not marked was seen on a trial page on 2026-12-30 (raw 18 §2).
 */
export const apiV2Indicators: Record<OverallStatus, IncidentImpact> = {
  [OverallStatus.allSystemsOperational]: IncidentImpact.none,
  [OverallStatus.partialSystemOutage]: IncidentImpact.major,
  [OverallStatus.majorSystemOutage]: IncidentImpact.critical,
  [OverallStatus.minorServiceOutage]: IncidentImpact.minor,
  [OverallStatus.partiallyDegradedService]: IncidentImpact.minor,
  // UNCONFIRMED: `minor`, as for the two above.
  [OverallStatus.degradedSystemService]: IncidentImpact.minor,
  [OverallStatus.serviceUnderMaintenance]: IncidentImpact.maintenance,
  [OverallStatus.systemUnderMaintenance]: IncidentImpact.maintenance,
};
