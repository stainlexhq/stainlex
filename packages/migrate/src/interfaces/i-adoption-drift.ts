import type { ISurfaceChange } from '@stainlex/surface';

import type { IAcceptedSurfaceChange } from './i-accepted-surface-change.js';
import type { IClassifiedDriftPath } from './i-classified-drift-path.js';
import type { IParityDifference } from './i-parity-difference.js';

/**
 * The classified generator drift D = diff(G0, T1) (repo adoption §4 step 3, M7 design §3.3 step 4).
 */
export interface IAdoptionDrift {
  /** Every public surface change between G0 and T1 that is not accepted, in ordinal path order; each one raised. */
  surfaceChanges: readonly ISurfaceChange[];
  /** The public surface changes that are accepted (D277, D279), in ordinal path order; raised as one finding. */
  acceptedChanges: readonly IAcceptedSurfaceChange[];
  /** Every changed path with its class, in ordinal order. */
  paths: readonly IClassifiedDriftPath[];
  /**
   * What the parity checks found, without check 2's accepted changes; empty when they passed or did
   * not run (no internal path).
   */
  parityDifferences: readonly IParityDifference[];
  /** Whether any `Adoption/PublicSurfaceDrift` was raised, which blocks adoption. */
  hasPublicDrift: boolean;
}
