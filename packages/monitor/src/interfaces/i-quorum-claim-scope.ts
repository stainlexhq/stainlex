import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IMonitorState } from './i-monitor-state.js';
import type { IRunHistorySummary } from './i-run-history-summary.js';

/**
 * What the quorum resolved before it decides and claims the checks of one run (F48 M17, design 2 §7.5).
 */
export interface IQuorumClaimScope {
  /** The shared store the claims are read from and created in. */
  store: IAlertClaimStore;
  /** The other locations' summaries, read once per run (step 1). */
  others: IRunHistorySummary[];
  /** This run's location. */
  location: string;
  /** This run's id, which a created claim names. */
  runId: string;
  /** When a claim is made, ISO 8601 UTC from `IClock`. */
  claimedAt: string;
  /** The state the previous run left: each check's `lastClaimSeq`. */
  previous: IMonitorState;
  /** `quorum.minFailingLocations`, above 1. */
  minFailingLocations: number;
  /** The runner's interval in milliseconds; `null` without one. */
  runnerIntervalMs: number | null;
}
