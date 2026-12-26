import { resolve } from 'node:path';

import { DiagnosticSeverity, stripUrlCredentials } from '@stainlex/diagnostics';
import {
  CliBumpObstacle,
  goModulePath,
  goSumPath,
  ReleaseFileInvalidException,
  releaseCliGuideUrl,
  releaseSourceBranch,
} from '@stainlex/release';
import {
  GitCommandFailedException,
  IntegrateRepoInvalidException,
  productionRemote,
} from '@stainlex/repo';

import type { ICliBumpFinding } from '../interfaces/i-cli-bump-finding.js';
import type { IPublishedRelease } from '../interfaces/i-published-release.js';
import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import type { IReleaseRunContext } from '../interfaces/i-release-run-context.js';

/** The target of the CLI. */
const cliTarget = 'cli';

/** What to do about anything that stopped the bump. */
const runAgainFix = 'Fix this, then run this job again; it does only what is left.';

/** What the finding says when the CLI could be raised, but is not. */
const obstacleFindings: Readonly<Record<CliBumpObstacle, ICliBumpFinding>> = {
  [CliBumpObstacle.otherModulePath]: {
    severity: DiagnosticSeverity.warning,
    reason: 'it does not import the Go SDK by the path that version is released under',
    fix: `Build the CLI again, so that ${releaseSourceBranch} imports that path, then run this job again.`,
  },
  [CliBumpObstacle.prereleaseForStableCli]: {
    severity: DiagnosticSeverity.note,
    reason: 'the version is a prerelease, and the CLI requires a stable one',
    fix: "To take it, raise the CLI by hand; the CLI's releases then follow the SDK's prereleases.",
  },
};

/**
 * Raises the CLI to the Go SDK version a release run just published (F38, D207 R-1, M10 task 833): one `fix(deps)` commit on
 * `next` of the CLI's own repository.
 *
 * @remarks
 * - The CLI's release pull request is its own release workflow's, which runs on that push: one run owns each pull request, so
 *   two never open it at once. No pull request spans two repositories.
 * - The commit is a fast-forward or nothing (P5). The Go SDK is released by then, so whatever stops the bump is a finding,
 *   never a failure of the run's own; a second run of the same job does only what is left.
 */
export class CliReleaseBumpService {
  /**
   * @param parts - git, the clone check and the bump's plan.
   */
  constructor(private readonly parts: IReleaseModeParts) {}

  /**
   * Bumps the CLI, when the released target has one. It never throws.
   *
   * @param context - the run's context, in the Go SDK's repository.
   * @param release - what was published.
   * @returns once the commit is pushed, or `Release/CliNotBumped` says why there is none.
   */
  async bumpCli(context: IReleaseRunContext, release: IPublishedRelease): Promise<void> {
    if (context.target.dependentCli === null) {
      return;
    }
    const finding = await this.pushBump(context, release).catch((failure: unknown) =>
      this.toFailureFinding(failure),
    );
    if (finding !== null) {
      this.report(context, release, finding);
    }
  }

  /** Pushes the commit from `next` as it stands; answers why there is none, or `null` when nothing is left to do. */
  private async pushBump(
    context: IReleaseRunContext,
    release: IPublishedRelease,
  ): Promise<ICliBumpFinding | null> {
    const setupFinding = this.findMissingSetup(context);
    if (setupFinding !== null) {
      return setupFinding;
    }
    const { gitBranchService, gitRepositoryService, productionCloneService } = this.parts;
    const outputPath = resolve(context.repositoryPath, context.cliPath ?? '');
    const productionRepo = context.target.dependentCli?.productionRepo ?? null;
    await productionCloneService.assertClone({ target: cliTarget, outputPath, productionRepo });
    await gitRepositoryService.fetch(outputPath, productionRemote);
    const sourceCommit = await gitBranchService.findTip(
      outputPath,
      `refs/remotes/${productionRemote}/${releaseSourceBranch}`,
    );
    return sourceCommit === null
      ? this.toError(
          `its repository has no '${releaseSourceBranch}' branch`,
          `Create '${releaseSourceBranch}' from its release branch and push it, then run this job again.`,
        )
      : this.commitBump(context, release, outputPath, sourceCommit);
  }

  /** What the workflow or the config does not say, or `null`. */
  private findMissingSetup({ cliPath, target }: IReleaseRunContext): ICliBumpFinding | null {
    const { pinnedSdkVersion = null, productionRepo = null } = target.dependentCli ?? {};
    if (pinnedSdkVersion !== null) {
      return {
        severity: DiagnosticSeverity.note,
        reason: `targets.cli.options.go_sdk_version keeps it at ${pinnedSdkVersion}`,
        fix: 'Remove the key to let each release of the Go SDK raise the CLI.',
      };
    }
    if (productionRepo === null) {
      return {
        severity: DiagnosticSeverity.warning,
        reason: "targets.cli.production_repo does not name the CLI's repository",
        fix: 'Set it to owner/repository, then run this job again.',
      };
    }
    return cliPath === null
      ? {
          severity: DiagnosticSeverity.warning,
          reason: "the cli_path input does not name a checkout of the CLI's repository",
          fix: "Check the CLI's repository out in the release workflow and set cli_path to its folder.",
        }
      : null;
  }

  /** Plans the commit and pushes it. */
  private async commitBump(
    context: IReleaseRunContext,
    release: IPublishedRelease,
    cliRepositoryPath: string,
    sourceCommit: string,
  ): Promise<ICliBumpFinding | null> {
    const { branchFilesService, cliDependencyBumpService, gitRepositoryService } = this.parts;
    const { commitTitle, files, obstacle } = await cliDependencyBumpService.planBump({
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
      copyCli: (directory) =>
        gitRepositoryService.archiveRevision(cliRepositoryPath, sourceCommit, directory),
    });
    if (obstacle !== null) {
      return obstacleFindings[obstacle];
    }
    if (files.length === 0) {
      return null;
    }
    const { isRejected } = await branchFilesService.pushFiles({
      repositoryPath: cliRepositoryPath,
      sourceCommit,
      requiredAncestor: sourceCommit,
      headBranch: releaseSourceBranch,
      files,
      message: { text: commitTitle, trailers: [] },
    });
    return isRejected
      ? this.toError(
          `its '${releaseSourceBranch}' moved while the commit was made, and nothing was forced`,
          'Run this job again; it does only what is left.',
        )
      : null;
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

  /** The finding of anything thrown on the way, a fault of stainlex's own too: the Go SDK is released all the same. */
  private toFailureFinding(failure: unknown): ICliBumpFinding {
    if (failure instanceof IntegrateRepoInvalidException) {
      return this.toError(
        `the checkout of its repository that cli_path names is not usable: ${failure.reason}`,
        `The repository must exist and have a commit, and the token must be able to read it. ${runAgainFix}`,
      );
    }
    const message = failure instanceof Error ? failure.message : String(failure);
    const reason = stripUrlCredentials(message).replace(/\.$/u, '');
    return this.toError(
      reason,
      failure instanceof GitCommandFailedException
        ? `The token needs 'contents: write' on the CLI's repository, and a rule that protects '${releaseSourceBranch}' must let it push. ${runAgainFix}`
        : runAgainFix,
    );
  }

  /** An Error: something to fix, so the run shows red although the Go SDK is out. */
  private toError(reason: string, fix: string): ICliBumpFinding {
    return { severity: DiagnosticSeverity.error, reason, fix };
  }

  /** Raises `Release/CliNotBumped`. */
  private report(
    { collector }: IReleaseRunContext,
    { version }: IPublishedRelease,
    { fix, reason, severity }: ICliBumpFinding,
  ): void {
    collector.add({
      code: 'Release/CliNotBumped',
      severity,
      message: `The Go SDK is released at v${version}, but the CLI was not raised to it: ${reason}.`,
      location: { spec: null, config: null, surface: null },
      target: cliTarget,
      fix: `${fix} See ${releaseCliGuideUrl}.`,
    });
  }
}
