import type { IReleaseBreakFinder } from '@stainlex/core';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type {
  CliDependencyBumpService,
  ConventionalCommitService,
  GoModuleFilesService,
  IReleasePullRequestParts,
  ReleaseConfigService,
} from '@stainlex/release';
import type {
  BranchFilesService,
  GitBranchService,
  GitRepositoryService,
  GitTagService,
  IGithubHostSettings,
  ProductionCloneService,
} from '@stainlex/repo';

import type { ActionInputService } from '../services/action-input.service.js';
import type { ReleaseTargetService } from '../services/release-target.service.js';
import type { IReleaseForgeHost } from './i-release-forge-host.js';

/** What release mode runs: the action's inputs, the config, git, the forge and the release rules. */
export interface IReleaseModeParts {
  /** The checkout the workflow runs in: the SDK repository. */
  readonly repositoryPath: string;
  /** Reads the inputs' Notes and the forge settings. */
  readonly actionInputService: ActionInputService;
  /** Resolves the repository's target from `stainless.yml` and reads its assets. */
  readonly releaseTargetService: ReleaseTargetService;
  /** Makes the run's collector. */
  readonly diagnosticsModule: IDiagnosticsModule;
  /** Fetches and reads files at a revision. */
  readonly gitRepositoryService: GitRepositoryService;
  /** Tells whether the clone holds a commit and whether another commit contains it. */
  readonly gitBranchService: GitBranchService;
  /** Lists remote branches and lands the release files on the PR's head branch. */
  readonly branchFilesService: BranchFilesService;
  /** Pushes the release tag. */
  readonly gitTagService: GitTagService;
  /** Lists the commits since the last release. */
  readonly conventionalCommitService: ConventionalCommitService;
  /** Reads `release-please-config.json`. */
  readonly releaseConfigService: ReleaseConfigService;
  /** Finds the breaks between the last release and `next`, passed to the plan as `source.breaks`. */
  readonly releaseBreakFinder: IReleaseBreakFinder;
  /** The version rules and release-file writers the release PR is planned with. */
  readonly releasePullRequestParts: IReleasePullRequestParts;
  /** Refuses a `cli_path` that is not a checkout of the CLI's repository (M10 task 833). */
  readonly productionCloneService: Pick<ProductionCloneService, 'assertClone'>;
  /** Reads and rewrites a CLI's `go.mod`, `go.sum` and imports. */
  readonly goModuleFilesService: GoModuleFilesService;
  /** Plans the commit that raises a CLI to a released Go SDK. */
  readonly cliDependencyBumpService: CliDependencyBumpService;
  /**
   * Makes the forge host from the run's settings.
   *
   * @param settings - the repository, the token and the API's base URL.
   * @returns the host.
   */
  createHost(settings: IGithubHostSettings): IReleaseForgeHost;
}
