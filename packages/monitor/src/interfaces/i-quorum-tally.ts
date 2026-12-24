import type { QuorumDecision } from '../enums/quorum-decision.enum.js';

/**
 * One check's fresh results across the locations, and what the quorum decides from them (F48 M17, design 2 §7.5
 * steps 1 and 2).
 */
export interface IQuorumTally {
  /** The decision. */
  decision: QuorumDecision;
  /** The locations whose fresh result failed, sorted. */
  failingLocations: string[];
  /** The locations with a fresh result, this one included, sorted. */
  freshLocations: string[];
}
