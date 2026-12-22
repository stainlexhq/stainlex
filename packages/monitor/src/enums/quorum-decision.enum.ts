/**
 * What the quorum decides about one check from every location's fresh result (F48 M17, design 2 §7.5 step 2).
 */
export enum QuorumDecision {
  /** At least `minFailingLocations` fresh results failed. */
  failing = 'failing',
  /** Fewer failed, and at least one fresh result passed. */
  passing = 'passing',
  /** Too few fresh locations reported to tell: nothing is claimed or sent for the check. */
  unknown = 'unknown',
}
