/**
 * Where and why a check failed, as its run record keeps it (F48 M17, appendix §A.3 `IRunHistoryCheck.failure`).
 */
export interface IRunHistoryCheckFailure {
  /** The failing step's 1-based position; `0` when the check failed before any step ran. */
  stepIndex: number;
  /** The failing step's label; empty when the check failed before any step ran. */
  stepLabel: string;
  /** One line saying what did not hold, from the redacted report, at most `historyFailureSummaryMaxLength` characters. */
  summary: string;
}
