/**
 * A check's newest failure in its location's summary (F48 M17, appendix §A.4 `lastFailure`).
 */
export interface IRunHistoryLastFailure {
  /** When the failing run started, ISO 8601 UTC. */
  startedAt: string;
  /** The failing run's id, which names its record and failure detail. */
  runId: string;
  /** The run record's one-line failure summary. */
  summary: string;
}
