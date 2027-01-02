import type { ISurfaceChange } from '@stainlex/surface';

import type { IAcceptedSurfaceChange } from './i-accepted-surface-change.js';

/**
 * The differences between G0's and T1's public surface, parted by whether `adopt` accepts them.
 */
export interface ISurfaceDriftJudgement {
  /** The accepted ones, each with its kind, in ordinal path order. */
  accepted: readonly IAcceptedSurfaceChange[];
  /** Every other one, in ordinal path order: each refuses the adoption. */
  refused: readonly ISurfaceChange[];
}
