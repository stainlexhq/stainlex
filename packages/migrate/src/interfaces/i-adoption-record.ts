import type { IAcceptedSurfaceChange } from './i-accepted-surface-change.js';
import type { IAdoptionIntegration } from './i-adoption-integration.js';

/**
 * What an adoption leaves in its scratch clone once step 5 committed G1, so a later
 * `stainlex adopt --resume` or `--rollback` acts on the same commits rather than a new G1, whose
 * push the remote's `generated`, already at the old G1, would refuse (task 626 note, item 5).
 */
export interface IAdoptionRecord {
  /** The target T1 was built for, as the surface readers name it. */
  target: string;
  /** The integrated branch (`next` or `main`), by name: the adoption PR's base. */
  integratedBranch: string;
  /**
   * The repository the forge opens the adoption PR on, as `owner/repo`; `null` when the target
   * names no `production_repo`.
   */
  forgeRepository: string | null;
  /** G0, G1, N0, and N1 or the conflict, as step 5 made them, or as a resume after review found them. */
  integration: IAdoptionIntegration;
  /**
   * The accepted differences of the public surface, which the pull request lists, a resumed push's too.
   * Absent from a record that an older stainlex wrote, which accepted none.
   */
  acceptedChanges?: readonly IAcceptedSurfaceChange[];
}
