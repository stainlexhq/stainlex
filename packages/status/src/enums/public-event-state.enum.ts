/**
 * The states in which an incident or a planned downtime may be on the page (F50, appendix 2 §I).
 *
 * @remarks
 * The list is what lets an event out: `draft`, `withdrawn` and `dismissed` are not in it, and a state somebody adds later
 * stays private until it is added here.
 */
export enum PublicEventState {
  /** An incident nobody understands yet. */
  investigating = 'investigating',
  /** An incident whose cause is known. */
  identified = 'identified',
  /** An incident that seems over and is watched. */
  monitoring = 'monitoring',
  /** An incident that is over. */
  resolved = 'resolved',
  /** Downtime that is planned. */
  scheduled = 'scheduled',
  /** Downtime that runs. */
  inProgress = 'in_progress',
  /** Downtime whose work is done and is being checked. */
  verifying = 'verifying',
  /** Downtime that is over. */
  completed = 'completed',
  /** Downtime that will not happen. */
  cancelled = 'cancelled',
}
