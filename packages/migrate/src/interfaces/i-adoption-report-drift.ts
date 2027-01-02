import type { IAcceptedDriftGroup } from './i-accepted-drift-group.js';
import type { IAdoptionDriftClassCount } from './i-adoption-drift-class-count.js';

/**
 * The drift section of the adoption report (repo adoption §4 step 3).
 */
export interface IAdoptionReportDrift {
  /** One count per class, in `DriftClass` order, zeros included. */
  classes: readonly IAdoptionDriftClassCount[];
  /**
   * The public items that block adoption, each one a sentence: every surface change that is not
   * accepted, then every parity difference. Empty when there is none.
   */
  publicItems: readonly string[];
  /** The accepted differences of the public surface, by kind, the kinds that can break code first. */
  acceptedItems: readonly IAcceptedDriftGroup[];
  /** Whether the drift touches the public surface, which blocks adoption. */
  hasPublicDrift: boolean;
}
