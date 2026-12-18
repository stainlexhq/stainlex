/**
 * What a trigger is built from: one failing check of one run (F48, M17 design §5.6, appendix §D.1). The channel
 * fills it from the run report; every text in it is already redacted.
 */
export interface IPagerDutyIncidentSource {
  /** The check's name: the `dedup_key`'s second part and the `component`. */
  checkName: string;
  /** The check's one-line failure; cut to 1,024 characters. */
  summary: string;
  /** The failing step's label; `null` when no step failed. */
  stepLabel: string | null;
  /** The failure, redacted; `null` when there is none to give. */
  failure: string | null;
  /** The run's id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** The run's label. */
  label: string;
  /** When the run started, ISO 8601 UTC. */
  startedAt: string;
}
