import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IQuorumCheckVerdict } from './i-quorum-check-verdict.js';

/**
 * What the quorum settled for a run (F48 M17, design 2 §7.5): one verdict per check that ran, and the run's
 * `Monitor/QuorumUnavailable` when any check alerts alone because of it.
 */
export interface IQuorumOutcome {
  /** This run's location, which a created claim names and whose deliveries it stamps as `claimedBy`. */
  location: string;
  /** One verdict per check of the run, in the report's order. */
  verdicts: IQuorumCheckVerdict[];
  /** At most one `Monitor/QuorumUnavailable` Warning, redacted. */
  diagnostics: IDiagnostic[];
}
