import type {
  ConfigBranchService,
  GeneratedCommitService,
  IntegrationChainService,
  IReviewRequestHost,
  ProductionCloneService,
} from '@stainlex/repo';

import type { DependencyReleaseService } from '../services/dependency-release.service.js';
import type { DependencyTreeService } from '../services/dependency-tree.service.js';
import type { DependencyTargetService } from '../services/dependency-target.service.js';
import type { IntegratedTreeCheckService } from '../services/integrated-tree-check.service.js';
import type { ScaffoldCommitService } from '../services/scaffold-commit.service.js';
import type { TargetBuildService } from '../services/target-build.service.js';

/**
 * The collaborators of `IntegrationService`, grouped so the constructor stays within the parameter
 * cap.
 */
export interface IIntegrationParts {
  /** Reads what a CLI's clone says of its own and the Go SDK's releases (M10 task 833). */
  dependencyReleaseService: DependencyReleaseService;
  /** Says which target of a run is built on one the run leaves out. */
  dependencyTargetService: DependencyTargetService;
  /** Finds the tree a target built on another is checked against (ruling R82). */
  dependencyTreeService: DependencyTreeService;
  /** Builds and checks each target, into the scratch directory. */
  targetBuildService: TargetBuildService;
  /** Refuses an output path that is not a clone of the target's production repository. */
  productionCloneService: ProductionCloneService;
  /** Commits a built tree onto `generated`. */
  generatedCommitService: GeneratedCommitService;
  /** Decides what a target's generated commit leaves to the user (M20 task 1552). */
  scaffoldCommitService: ScaffoldCommitService;
  /**
   * Makes the merge chain that finds each clone's integrated branch and carries the generated
   * commits onto it (F37), with the conflict review on the given forge, or on the local host when
   * none is given.
   */
  createIntegrationChainService: (reviewHost?: IReviewRequestHost) => IntegrationChainService;
  /**
   * Prepares and integrates a config branch's `codegen/<B>` and `integrated/<B>` (F37 branch
   * table), for `build --config-branch` (569-W).
   */
  configBranchService: ConfigBranchService;
  /** Type-checks each merged pick before it lands, bound to the run's SDK model (570-V). */
  integratedTreeCheckService: IntegratedTreeCheckService;
  /** The registered writers' targets: only these are built, so only these need a clone. */
  shippedTargets: readonly string[];
  /** The generator's version, recorded in each generated commit. */
  generatorVersion: string;
}
