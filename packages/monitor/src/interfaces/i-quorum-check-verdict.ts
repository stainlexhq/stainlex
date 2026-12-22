import type { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import type { IAlertClaim } from './i-alert-claim.js';

/**
 * What the quorum settled for one check of a run (F48 M17, design 2 §7.5): what this location does about its alerts,
 * and the claim behind that.
 */
export interface IQuorumCheckVerdict {
  /** The check's name. */
  checkName: string;
  /** What this location does about the check's alerts this run. */
  role: QuorumAlertRole;
  /**
   * The claim this location created (`opened`, `resolved`), found (`deduplicated`, or `held` when the newest claim
   * already says what the quorum decided); `null` when no claim was read or written.
   */
  claim: IAlertClaim | null;
  /** Why the location alerts alone, redacted; `null` for every other role. */
  problem: string | null;
}
