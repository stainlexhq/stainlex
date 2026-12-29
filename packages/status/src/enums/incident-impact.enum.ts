/**
 * How bad an incident is, with Statuspage's own names as values (F50, SP-36): the database and `/api/v2` hold them.
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/top-level-status-and-incident-impact-calculations/, in raw 15 §3.2,
 * retrieved 2026-12-28. `IncidentImpactService` works it out.
 */
export enum IncidentImpact {
  /** No component is affected. */
  none = 'none',
  /** Something is slow, or fails for some. */
  minor = 'minor',
  /** Something fails. */
  major = 'major',
  /** Everything it affects fails. */
  critical = 'critical',
  /** Planned work only. */
  maintenance = 'maintenance',
}
