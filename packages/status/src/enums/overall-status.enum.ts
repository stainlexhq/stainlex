/**
 * The page's overall status, as the text Statuspage shows for it (F50, SP-20).
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/, in raw 15 §2.2.
 * The article also writes "System Under Maintenance" as "Service Under Maintenance"; which one is live for several
 * components is UNCONFIRMED. Here the first is for several and the second for one, as in the article's two lists.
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
  /** At least one of several is under maintenance, and nothing is worse. */
  systemUnderMaintenance = 'System Under Maintenance',
  /** The only component is under maintenance. */
  serviceUnderMaintenance = 'Service Under Maintenance',
}
