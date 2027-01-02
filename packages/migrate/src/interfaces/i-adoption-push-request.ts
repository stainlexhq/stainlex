import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IAcceptedSurfaceChange } from './i-accepted-surface-change.js';
import type { IAdoptionIntegration } from './i-adoption-integration.js';
import type { IAdoptionWorkspace } from './i-adoption-workspace.js';

/**
 * What `stainlex adopt --push` publishes: step 5's commits in the scratch clone, once the run's
 * findings allow it.
 */
export interface IAdoptionPushRequest {
  /** The scratch clone holding G1 and N1, and the adopted repository whose `origin` is pushed to. */
  workspace: IAdoptionWorkspace;
  /** The integrated branch (`next` or `main`), by name: the adoption PR's base. */
  integratedBranch: string;
  /** G0, G1, N0, and N1 or the conflict, as step 5 made them. */
  integration: IAdoptionIntegration;
  /** The accepted differences of the public surface, which the PR lists by kind. */
  acceptedChanges: readonly IAcceptedSurfaceChange[];
  /** The run's diagnostics after reasoned suppressions; any Error or Fatal refuses the push. */
  diagnostics: readonly IDiagnostic[];
  /**
   * The repository the forge opens the PR on, as `owner/repo` (the target's `production_repo`
   * without its `#branch`). A push target that names another forge repository is refused before
   * anything is pushed; `null` compares nothing.
   */
  forgeRepository: string | null;
}
