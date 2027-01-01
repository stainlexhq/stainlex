import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IntegrationChainService } from '@stainlex/repo';

import type { IIntegrationClone } from './i-integration-clone.js';
import type { ITargetBuildInputs } from './i-target-build-inputs.js';

/**
 * The state of one `--integrate` run, shared by its commit steps.
 */
export interface IIntegrationRun {
  /** The write-targets stage's inputs: the SDK model holds the spec and config hashes. */
  readonly inputs: ITargetBuildInputs;
  /** Each built target's clone, in the workspace's order. */
  readonly clones: readonly IIntegrationClone[];
  /** `--push`: push the branches that moved to `origin` after each target, fast-forward only. */
  readonly isPushing: boolean;
  /** `--resume`: a conflict review that is still open fails the run instead of pausing it. */
  readonly isResuming: boolean;
  /** Whether the config branch's three branches are pushed to `origin` once integrated (F40). */
  readonly isPushingConfigBranch?: boolean;
  /** The config branch merged into each integrated branch after its integration, if any. */
  readonly mergedConfigBranch?: string;
  /** The merge chain of this run, whose conflict review is on the run's forge or the local host. */
  readonly integrationChainService: IntegrationChainService;
  /** The text each target's generated commit carries in place of the fixed one, by target; a target it leaves out gets the fixed text. */
  readonly commitMessageByTarget: ReadonlyMap<string, string>;
  /** Receives the `Repo/KeepFileKept` notes and the merge chain's `Repo/*` diagnostics. */
  readonly collector: DiagnosticCollector;
}
