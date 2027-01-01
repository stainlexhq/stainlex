import {
  GoModuleFilesService,
  ReleaseJsonService,
  ReleaseManifestService,
} from '@stainlex/release';
import {
  ConfigBranchResolutionService,
  ConfigBranchService,
  ConflictResolutionService,
  ConflictReviewService,
  CustomCodeInvariantService,
  GeneratedBranchService,
  GeneratedCommitService,
  GitBranchService,
  GitRepositoryService,
  type IIntegrationChainParts,
  IntegrationChainService,
  type IReviewRequestHost,
  LocalGitHost,
  MergeChainService,
  mergeGrammarSources,
  ProductionCloneService,
  UserScaffoldService,
} from '@stainlex/repo';
import { targetDependencies } from '@stainlex/config';
import { ModulePathService } from '@stainlex/target-go/naming';

import { gitExecutable } from './constants/git-executable.constant.js';
import type { IIntegrationParts } from './interfaces/i-integration-parts.js';
import type { IIntegrationWiring } from './interfaces/i-integration-wiring.js';
import { DependencyTreeService } from './services/dependency-tree.service.js';
import { DependencyTargetService } from './services/dependency-target.service.js';
import { DependencyReleaseService } from './services/dependency-release.service.js';
import { EnvService } from './services/env.service.js';
import { IntegratedTreeCheckService } from './services/integrated-tree-check.service.js';
import { IntegrationService } from './services/integration.service.js';
import { ScaffoldCommitService } from './services/scaffold-commit.service.js';
import { ScaffoldReportService } from './services/scaffold-report.service.js';
import { ToolchainService } from './services/toolchain.service.js';

/**
 * Wires `build --integrate`: git over the one child-process service, the clone check, the generated
 * commit, the merge chain onto the integrated branch (cherry-pick, the AST merge, the post-merge
 * type check, the custom-code invariant, the conflict review), the same chain onto a config
 * branch's `integrated/<B>` for `--config-branch` (569-W), and the target build that fills the
 * scratch directory.
 *
 * @param wiring - the runner, the target build, the shipped targets, the writers, the check runner
 *   and the version.
 * @returns the integration service.
 * @remarks
 * The review host is the forge a build request carries (the action's `build` mode, task 586-F),
 * else `LocalGitHost`, which is the CLI's. The local host's printed lines are dropped, because core
 * writes nothing to stdout (`--format json` must stay parseable): the branches and the local route
 * reach the user through `Repo/ConflictPrOpened` instead.
 */
export function createIntegrationService(wiring: IIntegrationWiring): IntegrationService {
  const gitRepositoryService = new GitRepositoryService(wiring.runner, gitExecutable);
  const generatedBranchService = new GeneratedBranchService(wiring.runner, gitExecutable);
  const gitBranchService = new GitBranchService(wiring.runner, gitExecutable);
  const localReviewHost = new LocalGitHost(() => undefined);
  const toolchain = new ToolchainService(new EnvService());
  const conflictResolution = new ConflictResolutionService(
    mergeGrammarSources,
    toolchain,
    wiring.runner,
  );
  const createChainParts = (reviewHost: IReviewRequestHost): IIntegrationChainParts => ({
    git: gitRepositoryService,
    branches: gitBranchService,
    generatedBranchService,
    mergeChain: new MergeChainService(gitRepositoryService),
    invariant: new CustomCodeInvariantService(gitRepositoryService),
    conflictReview: new ConflictReviewService(gitRepositoryService, gitBranchService, reviewHost),
  });
  return new IntegrationService({
    ...createDependencyParts(gitRepositoryService, gitBranchService),
    targetBuildService: wiring.targetBuildService,
    productionCloneService: new ProductionCloneService(
      gitRepositoryService,
      generatedBranchService,
    ),
    generatedCommitService: new GeneratedCommitService(
      gitRepositoryService,
      generatedBranchService,
    ),
    scaffoldCommitService: new ScaffoldCommitService(
      new UserScaffoldService(gitRepositoryService),
      new ScaffoldReportService(),
    ),
    createIntegrationChainService: (reviewHost?: IReviewRequestHost): IntegrationChainService => {
      const chainParts = createChainParts(reviewHost ?? localReviewHost);
      return new IntegrationChainService(
        chainParts,
        new ConfigBranchResolutionService(chainParts, conflictResolution),
      );
    },
    configBranchService: new ConfigBranchService(
      createChainParts(localReviewHost),
      conflictResolution,
    ),
    integratedTreeCheckService: new IntegratedTreeCheckService(
      wiring.writers,
      wiring.checkCommandRunnerService,
      toolchain,
      wiring.pythonCheckEnvironmentService,
    ),
    shippedTargets: wiring.shippedTargets,
    generatorVersion: wiring.generatorVersion,
  });
}

/**
 * Wires what a target built on another needs of it: a CLI of its Go SDK (F30).
 *
 * @param gitRepositoryService - reads a clone's history and trees.
 * @param gitBranchService - finds a clone's branches.
 * @returns the releases both have, the dependencies, and the tree a dependent is checked against.
 */
function createDependencyParts(
  gitRepositoryService: GitRepositoryService,
  gitBranchService: GitBranchService,
): Pick<
  IIntegrationParts,
  'dependencyReleaseService' | 'dependencyTargetService' | 'dependencyTreeService'
> {
  const dependencyTargetService = new DependencyTargetService(targetDependencies);
  return {
    dependencyReleaseService: new DependencyReleaseService({
      gitBranchService,
      history: gitRepositoryService.history,
      modulePathService: new ModulePathService(),
      goModuleFilesService: new GoModuleFilesService(),
      releaseManifestService: new ReleaseManifestService(new ReleaseJsonService()),
    }),
    dependencyTargetService,
    dependencyTreeService: new DependencyTreeService(
      dependencyTargetService,
      gitRepositoryService,
      new MergeChainService(gitRepositoryService),
    ),
  };
}
