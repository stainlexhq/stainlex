import type { IShapeMember } from './i-shape-member.js';

/**
 * A method or model that `--skip-unsupported` leaves out when it names a skipped model
 * (`SkippedMemberCascadeService`, task 1313).
 */
export interface ISkipCandidate {
  /** The member. */
  member: IShapeMember;
  /** The targets that already leave it out (`excludedTargets`). */
  excludedTargets: readonly string[];
  /** The declared models its types name. */
  usedModelNames: readonly string[];
}
