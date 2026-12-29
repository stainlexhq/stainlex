/**
 * How bad an incident is (F50, SP-36), with Statuspage's own names as values: the database and `/api/v2` hold them.
 *
 * @remarks
 * Source: the live files of Statuspage's own page, in raw 15 §9.2, retrieved 2026-12-28.
 */
export enum IncidentImpact {
  /** Nothing is affected. */
  none = 'none',
  /** A little is. */
  minor = 'minor',
  /** Much is. */
  major = 'major',
  /** Everything is. */
  critical = 'critical',
  /** It is planned downtime. */
  maintenance = 'maintenance',
}
