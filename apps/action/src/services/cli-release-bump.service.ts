import { resolve } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  goModulePath,
  goSumPath,
  ReleaseFileInvalidException,
  releaseSourceBranch,
} from '@stainlex/release';
import { productionRemote } from '@stainlex/repo';

import type { IPublishedRelease } from '../interfaces/i-published-release.js';
import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import type { IReleaseRunContext } from '../interfaces/i-release-run-context.js';

/** The target of the CLI. */
const cliTarget = 'cli';

/**
 * Raises the CLI to the Go SDK version a release run just published (F38, D207 R-1, M10 task 833): one `fix(deps)` commit on
 * `next` of the CLI's own repository.
 *
 * @remarks
 * - The CLI's release pull request is its own release workflow's, which runs on that push: one run owns each pull request, so
 *   two never open it at once. No pull request spans two repositories.
 * - The commit is a fast-forward or nothing (P5). The Go SDK is released by then, so whatever stops the bump is reported and
 *   undoes nothing; a second run of the same job does only what is left.
 */
export class CliReleaseBumpService {
  /**
   * @param parts - git, the clone check and the bump's plan.
   */
  constructor(private readonly parts: IReleaseModeParts) {}

  /**
   * Bumps the CLI, when the released target has one.
   *
   * @param context - the run's context, in the Go SDK's repository.
   * @param release - what was published.
   * @returns once the commit is pushed, or `Release/CliNotBumped` says why there is none.
   * @throws IntegrateRepoInvalidException when `cli_path` is not a checkout of the CLI's repository.
   * @throws ReleaseFileInvalidException when either repository has no `go.mod`.
   * @throws GoModuleDownloadFailedException when Go cannot load the released version.
   * @throws GitCommandFailedException when git cannot fetch, read or push.
   */
  async bumpCli(context: IReleaseRunContext, release: IPublishedRelease): Promise<void> {
    const { cliPath, target } = context;
    if (target.dependentCli === null) {
      return;
    }
    const { pinnedSdkVersion, productionRepo } = target.dependentCli;
    if (pinnedSdkVersion !== null) {
      this.reportNotBumped(
        context,
        DiagnosticSeverity.note,
        `targets.cli.options.go_sdk_version keeps it at ${pinnedSdkVersion}`,
        'Remove the key to let each release of the Go SDK raise the CLI.',
      );
    } else if (cliPath === null) {
      this.reportNotBumped(
        context,
        DiagnosticSeverity.warning,
        "the cli_path input does not name a checkout of the CLI's repository",
        "Check the CLI's repository out in the release workflow and set cli_path to its folder.",
      );
    } else {
      const outputPath = resolve(context.repositoryPath, cliPath);
      await this.parts.productionCloneService.assertClone({
        target: cliTarget,
        outputPath,
        productionRepo,
      });
      await this.pushBump(context, release, outputPath);
    }
  }

  /** Plans the commit from `next` as it stands and pushes it. */
  private async pushBump(
    context: IReleaseRunContext,
    release: IPublishedRelease,
    cliRepositoryPath: string,
  ): Promise<void> {
    const { branchFilesService, cliDependencyBumpService, gitRepositoryService } = this.parts;
    await gitRepositoryService.fetch(cliRepositoryPath, productionRemote);
    const sourceCommit = await gitRepositoryService.resolveRevision(
      cliRepositoryPath,
      `refs/remotes/${productionRemote}/${releaseSourceBranch}`,
    );
    const { commitTitle, files, problem } = await cliDependencyBumpService.planBump({
      goMod: await this.readGoMod(cliRepositoryPath, sourceCommit),
      goSum:
        (await gitRepositoryService.history.readFileAt(
          cliRepositoryPath,
          sourceCommit,
          goSumPath,
        )) ?? '',
      release: {
        path: await this.readSdkModulePath(context, release),
        version: `v${release.version}`,
      },
    });
    if (problem !== null) {
      this.reportNotBumped(
        context,
        DiagnosticSeverity.warning,
        problem,
        `Build the CLI again, so that ${releaseSourceBranch} imports the Go SDK by its released path.`,
      );
      return;
    }
    if (files.length === 0) {
      return;
    }
    const { isRejected } = await branchFilesService.pushFiles({
      repositoryPath: cliRepositoryPath,
      sourceCommit,
      requiredAncestor: sourceCommit,
      headBranch: releaseSourceBranch,
      files,
      message: { text: commitTitle, trailers: [] },
    });
    if (isRejected) {
      this.reportNotBumped(
        context,
        DiagnosticSeverity.error,
        `its '${releaseSourceBranch}' moved while the commit was made, and nothing was forced`,
        'Run the release workflow again; it does only what is left.',
      );
    }
  }

  /** The path the released Go SDK is imported by, from its own `go.mod`. */
  private async readSdkModulePath(
    { repositoryPath }: IReleaseRunContext,
    { commit }: IPublishedRelease,
  ): Promise<string> {
    const path = this.parts.goModuleFilesService.readModulePath(
      await this.readGoMod(repositoryPath, commit),
    );
    if (path === null) {
      throw new ReleaseFileInvalidException(goModulePath, `it names no module at ${commit}`);
    }
    return path;
  }

  /** Reads `go.mod` of a commit, which every repository here has. */
  private async readGoMod(repositoryPath: string, commit: string): Promise<string> {
    const { history } = this.parts.gitRepositoryService;
    const text = await history.readFileAt(repositoryPath, commit, goModulePath);
    if (text === null) {
      throw new ReleaseFileInvalidException(goModulePath, `the file does not exist at ${commit}`);
    }
    return text;
  }

  /** Raises `Release/CliNotBumped`. */
  private reportNotBumped(
    { collector }: IReleaseRunContext,
    severity: DiagnosticSeverity,
    reason: string,
    fix: string,
  ): void {
    collector.add({
      code: 'Release/CliNotBumped',
      severity,
      message: `The Go SDK is released, but the CLI was not raised to it: ${reason}.`,
      location: { spec: null, config: null, surface: null },
      target: cliTarget,
      fix,
    });
  }
}
