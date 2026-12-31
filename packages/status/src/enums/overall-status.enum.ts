/**
 * The page's overall status, as the text Statuspage shows for it (F50, SP-20).
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/, in raw 15 §2.2.
 * The article writes both "System Under Maintenance" and "Service Under Maintenance". A page with several components, one of
 * them under maintenance, showed the second (raw 18 §2), so that is the one we use. UNCONFIRMED: when the first is shown.
 */
export enum OverallStatus {
  /** Every component works, or there is none. */
  allSystemsOperational = 'All Systems Operational',
  /** Every component is down. */
  majorSystemOutage = 'Major System Outage',
  /** Every component is partly down, or at least one is down. */
  partialSystemOutage = 'Partial System Outage',
  /** At least one of several is partly down. */
  minorServiceOutage = 'Minor Service Outage',
  /** All of several are degraded. */
  degradedSystemService = 'Degraded System Service',
  /** At least one of several is degraded, or the only one is. */
  partiallyDegradedService = 'Partially Degraded Service',
  /** Only in models from before 2026-12-30, which are still read. */
  systemUnderMaintenance = 'System Under Maintenance',
  /** At least one component is under maintenance, and nothing is worse. */
  serviceUnderMaintenance = 'Service Under Maintenance',
}
