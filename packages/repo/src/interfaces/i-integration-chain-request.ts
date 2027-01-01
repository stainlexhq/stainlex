import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';

/**
 * What carrying one clone's generated commits onto its integrated branch needs (F37 merge chain).
 */
export interface IIntegrationChainRequest {
  /** The clone's working directory. */
  readonly repositoryPath: string;
  /** The target the clone holds, for example `typescript`, named on every diagnostic. */
  readonly target: string;
  /** The integrated branch, by name: `next`, or the release branch before a first release. */
  readonly integratedBranch: string;
  /** What this build committed on `generated`, or `null` when it committed nothing. */
  readonly committedGenerated: string | null;
  /** `--push`: push the branches that moved to `origin` afterwards, fast-forward only. */
  readonly isPushing: boolean;
  /** `--resume`: a conflict review that is still open fails the run instead of pausing it. */
  readonly isResuming: boolean;
  /**
   * The config branch this run merges into the integrated branch afterwards, if any: a conflict a
   * human resolved on it is not reopened here (F37 acceptance 4).
   */
  readonly mergedConfigBranch?: string;
  /**
   * The target's type check, which every pick passes before it lands (F37 post-merge vetting);
   * core binds it to the run's SDK model.
   */
  readonly treeCheck: IIntegratedTreeCheck;
}
