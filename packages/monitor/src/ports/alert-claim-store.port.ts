import type { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';

/**
 * Keeps the quorum's claims in the shared history store (F48 M17, appendix §A.1 and §C.3, design 2 §7.5): one
 * create-only object per change of a check, so of several locations deciding the same change only one sends it.
 *
 * @remarks
 * Every history adapter implements it in its own file: the file store with a create-only hard link, S3 with
 * `If-None-Match: *` (S3-COND), Cloud Storage with `ifGenerationMatch=0`, D1 with the `(checkName, seq)` primary key.
 * The R2 binding answers `unavailable`, because its create-only form is UNCONFIRMED (raw 14 G3), so a Workers run on
 * R2 alerts alone with `Monitor/QuorumUnavailable`.
 */
export interface IAlertClaimStore {
  /**
   * Reads a check's newest claim.
   *
   * @param check - the check's name.
   * @returns the claim with the highest `seq`; `null` when the check has none.
   * @throws Error when the claims cannot be listed or the newest cannot be read or parsed; the quorum then alerts
   *   alone.
   */
  latestClaim(check: string): Promise<IAlertClaim | null>;

  /**
   * Reads a check's newest claims, for the dashboard (design 2 §7.5: which location sent each change, and when).
   *
   * @param check - the check's name.
   * @param kept - how many of the newest to read.
   * @returns up to `kept` claims, newest first; a claim that cannot be read or parsed is left out, and none when they
   *   cannot be listed. Never rejects.
   */
  readClaims(check: string, kept: number): Promise<IAlertClaim[]>;

  /**
   * Writes a claim, create-only: it never replaces a claim of the same check and `seq`.
   *
   * @param claim - the next claim.
   * @returns `created`; `exists` when that `seq` is already claimed; `unavailable` for any other failure. Never
   *   rejects.
   */
  createClaim(claim: IAlertClaim): Promise<ClaimCreateOutcome>;
}
