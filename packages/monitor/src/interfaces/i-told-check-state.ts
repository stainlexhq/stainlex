/**
 * What the alert channels know of a check while a change is still to be told (F50, appendix 2 §G): the check's entry as
 * the last run that got to its alerts left it.
 */
export interface IToldCheckState {
  /** When the check had last run then, ISO 8601 UTC; `null` for a check no such run has reached. */
  lastRunAt: string | null;
  /** The runs failed in a row then; `0` when it passed. */
  consecutiveFailures: number;
  /** When that run of failures began, ISO 8601 UTC; `null` when it passed. */
  failingSince: string | null;
}
