import type { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';

/**
 * One quorum claim of a check (F48 M17, appendix §C.3, design 2 §7.5): kept create-only in the shared history store
 * at `history/claims/<check>/<seq>.json` (D1: `_stainlex_monitor_claim`), so exactly one location sends each change.
 */
export interface IAlertClaim {
  /** The check's name. */
  check: string;
  /** The claim's sequence, 1, 2, …: odd claims are `open`, even ones `resolve`. */
  seq: number;
  /** Whether it opened or resolved the incident. */
  kind: AlertClaimKind;
  /** The location that created it, and so sent the change. */
  location: string;
  /** When it was created, ISO 8601 UTC from `IClock`. */
  claimedAt: string;
  /** The run that created it. */
  runId: string;
  /** The locations whose fresh result failed when it was decided, sorted. */
  failingLocations: string[];
  /** The locations with a fresh result when it was decided, sorted. */
  freshLocations: string[];
}
