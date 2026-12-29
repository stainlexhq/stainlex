/**
 * The states of an incident and of a planned downtime (F50, appendix 2 §I): the values of the `state` columns of `incident`
 * and `incidentUpdate`. Which may follow which is in `incidentMoves` alone.
 *
 * @remarks
 * The public ones have Statuspage's names, which `/api/v2` shows: raw 15 §3.1 and §9, retrieved 2026-12-28.
 */
export enum IncidentState {
  /** Prepared by the monitor and seen by the team only. */
  draft = 'draft',
  /** A draft whose failure was over before anyone published it. */
  withdrawn = 'withdrawn',
  /** A draft a person waved away. */
  dismissed = 'dismissed',
  /** Public: something is wrong, and the team is looking for the cause. */
  investigating = 'investigating',
  /** Public: the cause is known. */
  identified = 'identified',
  /** Public: it is mended, and the team is watching it. */
  monitoring = 'monitoring',
  /** Public: it is over. */
  resolved = 'resolved',
  /** Downtime that is still to come. */
  scheduled = 'scheduled',
  /** Downtime that is going on. */
  inProgress = 'in_progress',
  /** Downtime whose work is done and is being checked. */
  verifying = 'verifying',
  /** Downtime that is over. */
  completed = 'completed',
  /** Downtime that was called off. */
  cancelled = 'cancelled',
}
