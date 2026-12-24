/** The `payload.custom_details` of a trigger (F48, M17 appendix §D.1). */
export interface IPagerDutyCustomDetails {
  /** The failing step's label; `null` when no step failed, as for a skipped check. */
  stepLabel: string | null;
  /** The failure, redacted; `null` when there is none to give. */
  failure: string | null;
  /** The run's id. */
  runId: string;
  /** Where the run ran. */
  location: string;
}
