import { setTimeout as delay } from 'node:timers/promises';

import { createConfigModule } from '@stainlex/config';
import {
  ChildProcessService,
  childProcessKillGraceMs,
  createReleaseBreakFinder,
  DiagnosticsDeltaService,
  DiffReportService,
  EnvService,
  type IStainlexCore,
  SystemClock,
  ToolchainService,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import {
  ChangelogWriterService,
  CliDependencyBumpService,
  CommitMessageService,
  ConventionalCommitService,
  ExtraFilesUpdaterService,
  GoModuleFilesService,
  GoModuleUpgradeService,
  ImplicitVersionFilesService,
  ReleaseConfigService,
  ReleaseJsonService,
  ReleaseManifestService,
  ReleaseTitleService,
  VersionRulesService,
} from '@stainlex/release';
import {
  BranchFilesService,
  GeneratedBranchService,
  GitBranchService,
  GitCommitReaderService,
  GithubGitHost,
  GitRepositoryService,
  GitTagService,
  ProductionCloneService,
} from '@stainlex/repo';
import { YamlSourceService } from '@stainlex/source-positions';

import type { IActionModeRunner } from './interfaces/i-action-mode-runner.js';
import type { IReleaseModeParts } from './interfaces/i-release-mode-parts.js';
import type { ActionInputService } from './services/action-input.service.js';
import { ActionReporterService } from './services/action-reporter.service.js';
import { ArtefactPackService } from './services/artefact-pack.service.js';
import { BuildModeService } from './services/build-mode.service.js';
import { CommitMessageBlockService } from './services/commit-message-block.service.js';
import { CommitMessageFromDiffService } from './services/commit-message-from-diff.service.js';
import { GitlabPreviewNoteService } from './services/gitlab-preview-note.service.js';
import { MergeModeService } from './services/merge-mode.service.js';
import { PreviewCommentRendererService } from './services/preview-comment-renderer.service.js';
import { PreviewCommentService } from './services/preview-comment.service.js';
import { PreviewModeService } from './services/preview-mode.service.js';
import { ReleaseTargetService } from './services/release-target.service.js';

/** The git the action runs: `git` from `PATH`, as the pipeline's own git services do. */
const gitExecutable = 'git';

/**
 * Wires the `preview` mode (F40, M6 task 587).
 *
 * @param stainlexCore - the pipeline, which builds and diffs base and head.
 * @param actionInputService - raises the Notes for set inputs the mode does not use.
 * @returns the mode's runner.
 */
export function createPreviewModeRunner(
  stainlexCore: IStainlexCore,
  actionInputService: ActionInputService,
): IActionModeRunner {
  const envService = new EnvService();
  const childProcessService = new ChildProcessService(envService, childProcessKillGraceMs);
  const { diagnosticJsonService } = createDiagnosticsModule();
  const diffReportService = new DiffReportService(diagnosticJsonService);
  const gitBranchService = new GitBranchService(childProcessService, gitExecutable);
  return new PreviewModeService({
    stainlexCore,
    actionInputService,
    diffReportService,
    gitBranchService,
    gitlabPreviewNoteService: new GitlabPreviewNoteService(
      new PreviewCommentRendererService(new CommitMessageBlockService()),
    ),
    previewCommentService: new PreviewCommentService(
      new DiagnosticsDeltaService(diagnosticJsonService),
      diffReportService,
      new CommitMessageService(),
    ),
    artefactPackService: new ArtefactPackService({
      childProcessService,
      toolchain: new ToolchainService(envService),
      gitBranchService,
      gitRepositoryService: new GitRepositoryService(childProcessService, gitExecutable),
      generatedBranchService: new GeneratedBranchService(childProcessService, gitExecutable),
    }),
  });
}

/**
 * Wires what the `release` mode runs (F38, F40, M6 task 591): git, the config, the release rules and
 * the GitHub adapter. The mode itself is `new ReleaseModeService(parts)`.
 *
 * @param actionInputService - raises the Notes for set inputs and reads the forge settings.
 * @param repositoryPath - the SDK repository's checkout.
 * @returns the parts.
 */
export function createReleaseModeParts(
  actionInputService: ActionInputService,
  repositoryPath: string,
): IReleaseModeParts {
  const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
  const yamlSourceService = new YamlSourceService();
  const releaseJsonService = new ReleaseJsonService();
  const versions = new VersionRulesService();
  const extraFiles = new ExtraFilesUpdaterService(releaseJsonService, yamlSourceService);
  const gitRepositoryService = new GitRepositoryService(childProcessService, gitExecutable);
  const goModuleFilesService = new GoModuleFilesService();
  return {
    repositoryPath,
    actionInputService,
    releaseTargetService: new ReleaseTargetService(
      createConfigModule(yamlSourceService),
      gitRepositoryService.pathHistory,
    ),
    diagnosticsModule: createDiagnosticsModule(),
    gitRepositoryService,
    gitBranchService: new GitBranchService(childProcessService, gitExecutable),
    branchFilesService: new BranchFilesService(childProcessService, gitExecutable),
    gitTagService: new GitTagService(childProcessService, gitExecutable),
    conventionalCommitService: new ConventionalCommitService(
      new GitCommitReaderService(childProcessService, gitExecutable),
    ),
    releaseConfigService: new ReleaseConfigService(releaseJsonService, yamlSourceService),
    releaseBreakFinder: createReleaseBreakFinder(childProcessService, gitRepositoryService),
    releasePullRequestParts: {
      versions,
      changelog: new ChangelogWriterService(new SystemClock()),
      manifests: new ReleaseManifestService(releaseJsonService),
      extraFiles,
      implicitFiles: new ImplicitVersionFilesService(releaseJsonService, extraFiles),
      titles: new ReleaseTitleService(versions),
    },
    productionCloneService: new ProductionCloneService(
      gitRepositoryService,
      new GeneratedBranchService(childProcessService, gitExecutable),
    ),
    goModuleFilesService,
    cliDependencyBumpService: new CliDependencyBumpService(
      goModuleFilesService,
      createGoModuleUpgradeService(childProcessService),
      versions,
    ),
    createHost: (settings) => new GithubGitHost(settings),
  };
}

/**
 * Wires the service that raises a CLI to a Go SDK release (F38, M10 task 833). It says on standard error that it waits for
 * the module proxy, since standard output holds the diagnostics.
 *
 * @param childProcessService - runs Go.
 * @returns the service.
 */
function createGoModuleUpgradeService(
  childProcessService: ChildProcessService,
): GoModuleUpgradeService {
  const reporter = new ActionReporterService(createDiagnosticsModule().diagnosticJsonService);
  return new GoModuleUpgradeService(
    new ToolchainService(new EnvService()),
    childProcessService,
    new SystemClock(),
    {
      wait: (milliseconds) => delay(milliseconds),
      report: (line): void => {
        reporter.writeErr(`${line}\n`);
      },
    },
  );
}

/**
 * Wires the commit messages `build --integrate` computes from the SDK-model diff (F38, task 574),
 * which the `build` and `merge` modes share.
 *
 * @param stainlexCore - the pipeline, which diffs.
 * @returns the service.
 */
function createCommitMessageFromDiffService(
  stainlexCore: Pick<IStainlexCore, 'diff'>,
): CommitMessageFromDiffService {
  const { diagnosticJsonService } = createDiagnosticsModule();
  return new CommitMessageFromDiffService(
    stainlexCore,
    new PreviewCommentService(
      new DiagnosticsDeltaService(diagnosticJsonService),
      new DiffReportService(diagnosticJsonService),
      new CommitMessageService(),
    ),
  );
}

/**
 * Wires the `build` mode (F40; M6 design §3.2.9), whose generated commit carries the message computed
 * from the SDK-model diff.
 *
 * @param stainlexCore - the pipeline, which builds with `--integrate --push`, diffs for the
 *   commit message and drafts a config with `init` for `guess_config`.
 * @param actionInputService - raises the Notes for set inputs the mode does not use.
 * @param startDirectory - the checkout the run starts in.
 * @param childProcessService - runs git, for the shallow-checkout check.
 * @returns the mode, which runs standalone and as push mode's fallback.
 */
export function createBuildModeRunner(
  stainlexCore: Pick<IStainlexCore, 'build' | 'diff' | 'init'>,
  actionInputService: ActionInputService,
  startDirectory: string,
  childProcessService: ChildProcessService,
): BuildModeService {
  const gitRepositoryService = new GitRepositoryService(childProcessService, gitExecutable);
  return new BuildModeService({
    stainlexCore,
    workspaceDiscoveryService: createConfigModule(new YamlSourceService())
      .workspaceDiscoveryService,
    diagnosticsModule: createDiagnosticsModule(),
    actionInputService,
    commitMessageFromDiffService: createCommitMessageFromDiffService(stainlexCore),
    gitRepositoryService,
    gitHistoryService: gitRepositoryService.history,
    startDirectory,
  });
}

/**
 * Wires the `merge` mode (F40, M6 task 590).
 *
 * @param stainlexCore - the pipeline, which lists the targets, diffs for a computed message and
 *   builds with `--integrate --push`.
 * @param actionInputService - raises the Notes for set inputs the mode does not use, and connects
 *   to the forge.
 * @param startDirectory - the checkout the run starts in, at the merge commit.
 * @returns the mode, which runs standalone and takes push mode's hand-off.
 */
export function createMergeModeRunner(
  stainlexCore: Pick<IStainlexCore, 'build' | 'diff'>,
  actionInputService: ActionInputService,
  startDirectory: string,
): MergeModeService {
  return new MergeModeService({
    stainlexCore,
    actionInputService,
    commitMessageBlockService: new CommitMessageBlockService(),
    commitMessageFromDiffService: createCommitMessageFromDiffService(stainlexCore),
    startDirectory,
  });
}
