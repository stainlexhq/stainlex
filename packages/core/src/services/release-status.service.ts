import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { findTargetsNamingRepository } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type IBreakingChangeAcknowledgement,
  type IReleaseConfig,
  type IVersionRules,
  releaseConfigFileName,
  ReleaseFileInvalidException,
  releaseManifestFileName,
  releaseTagPrefix,
  rootPackagePath,
} from '@stainlex/release';

import { ReleaseRepositoryUrlException } from '../exceptions/release-repository-url.exception.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IBuildWithRunState } from '../interfaces/i-build-with-run-state.js';
import type { IReleaseBreakRange } from '../interfaces/i-release-break-range.js';
import type { IReleaseStatusOutcome } from '../interfaces/i-release-status-outcome.js';
import type { IReleaseStatusParts } from '../interfaces/i-release-status-parts.js';

/** The remote the changelog's repository address comes from. */
const originRemote = 'origin';

/** The revision the commits since the last release run up to. */
const releaseTip = 'HEAD';

/** `git@host:owner/repo.git`, the form git calls scp-like. */
const scpLikeUrlPattern = /^[^@/:]+@([^:/]+):(.+?)(?:\.git)?\/?$/;

/** `ssh://`, `git://`, `http://` or `https://`, with optional user and port, then `host/owner/repo.git`. */
const schemeUrlPattern =
  /^(?:ssh|git|https?):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/;

/**
 * Answers `stainlex release status` (F38, F42): the next version, the changelog preview and the
 * maturity-ladder position, from the local repository alone.
 *
 * @remarks
 * - Offline: it reads the release files and git's own stores, and runs the lint pass. It never
 *   fetches, so a tag the clone lacks is a `RevisionNotFoundException` of the repo package,
 *   surfaced unchanged.
 * - The commits are those from the tag of the manifest's version (`v` per `include-v-in-tag`) to
 *   `HEAD`. `HEAD` rather than `next` is a choice (UNCONFIRMED): the command reports on what is
 *   checked out, and the release PR's own branch is `next` (F38).
 * - **Detected breaks (577-B).** The same breaks release mode bumps for: the surface at the manifest
 *   version's tag against `HEAD`, read by the surface reader of the target whose `production_repo`
 *   names the `origin` repository, with the config's ignore rules, through `IReleaseBreakFinder`. A
 *   break marks the bump breaking (`VersionRulesService.applyDetectedBreaks`). When no target names the
 *   repository, or the target has no surface reader, `Breaking/DetectionNotRun` (Warning) is raised
 *   instead of a silent empty list; it is listed with the findings but is not an input of the maturity
 *   position, which reads the lint pass and the release config alone.
 * - The root package only (`.`); a manifest naming other packages is read for `.` alone.
 * - The compare link's address is the `origin` remote's, as a web address; ports are dropped, which
 *   is UNCONFIRMED for a self-hosted forge on a non-default port.
 */
export class ReleaseStatusService {
  /**
   * @param parts - the lint pass, git and the release package's services.
   */
  constructor(private readonly parts: IReleaseStatusParts) {}

  /**
   * Reads the repository's release state.
   *
   * @param request - where stainlex was run, the config and spec overrides the lint pass uses, and
   *   the `--fail-on` threshold.
   * @returns the next version, its changelog preview, the maturity position and whether a finding
   *   is at or above the threshold.
   * @throws DomainException when the lint pass fails deliberately (a missing config or spec), the
   *   release config is missing or invalid (`releaseFileInvalid`), the manifest is invalid, a tag the
   *   manifest names is not in the repository, or `origin` has no usable address
   *   (`releaseRepositoryUrl`). Also, when commits are to be released: the finder's
   *   `SurfaceExtractionException` (a tag's tree has no SDK entry or its surface cannot be read) and
   *   `ToolchainNotFoundException` (a Python or Go target's reader needs a toolchain that is not on
   *   the machine), surfaced unchanged.
   */
  async releaseStatus(request: IBuildRequest): Promise<IReleaseStatusOutcome> {
    const lintRun = await this.parts.buildService.lintWithRunState(request);
    if (lintRun.outcome.error !== null) {
      throw lintRun.outcome.error;
    }
    const repositoryPath = await this.parts.gitRepositoryService.resolveTopLevel(
      request.startDirectory,
    );
    const collector = this.parts.diagnosticsModule.createCollector();
    const config = await this.readConfig(repositoryPath, collector);
    const currentVersion = await this.readCurrentVersion(repositoryPath);
    const releaseTag =
      currentVersion === null
        ? null
        : `${config.includeVInTag ? releaseTagPrefix : ''}${currentVersion}`;
    const commits =
      releaseTag === null
        ? []
        : await this.parts.conventionalCommitService.listCommitsSince(
            repositoryPath,
            releaseTip,
            releaseTag,
          );
    const maturityFindings = [...lintRun.outcome.diagnostics, ...collector.list()];
    const breaks =
      commits.length === 0
        ? []
        : await this.detectBreaks(lintRun, collector, { repositoryPath, baseRevision: releaseTag });
    const nextVersion = this.parts.versionRulesService.resolveNextVersion(
      currentVersion,
      this.parts.versionRulesService.applyDetectedBreaks(commits, breaks),
      this.toVersionRules(config),
    );
    const diagnostics = [...lintRun.outcome.diagnostics, ...collector.list()];
    return {
      currentVersion,
      nextVersion,
      changelogPreview:
        nextVersion === null
          ? null
          : this.parts.changelogWriterService.writeSection({
              version: nextVersion,
              previousVersion: currentVersion,
              repositoryUrl: await this.resolveRepositoryUrl(repositoryPath),
              includeVInTag: config.includeVInTag,
              sections: config.changelogSections,
              commits,
            }),
      maturity: this.parts.maturityLadderService.placeOnLadder(maturityFindings),
      diagnostics,
      isFailing: this.parts.diagnosticsModule.failOnPolicyService.isFailing(
        diagnostics,
        request.failOn,
      ),
    };
  }

  /**
   * Finds the breaks since the last release, as release mode does.
   *
   * @param lintRun - the lint pass's end state: the config's targets and ignore rules.
   * @param collector - receives `Breaking/DetectionNotRun` (Warning) when detection could not run.
   * @param range - the repository and the last release's tag, `null` before a first release.
   * @returns the breaks; empty when detection did not run, with the finding raised.
   * @throws RevisionNotFoundException, SurfaceExtractionException, ToolchainNotFoundException or
   *   GitCommandFailedException from the finder, surfaced unchanged.
   */
  private async detectBreaks(
    lintRun: IBuildWithRunState,
    collector: DiagnosticCollector,
    range: IReleaseBreakRange,
  ): Promise<readonly IBreakingChangeAcknowledgement[]> {
    const { repositoryPath, baseRevision } = range;
    const repository = await this.readOriginRepository(repositoryPath);
    const names =
      repository === null
        ? []
        : findTargetsNamingRepository(lintRun.targets, repository, lintRun.githubOrg);
    const [targetName] = names;
    if (targetName === undefined || names.length > 1) {
      this.raiseNoTargetFinding(collector, repository, names);
      return [];
    }
    const breaks = await this.parts.releaseBreakFinder.findBreaks({
      repositoryPath,
      baseRevision,
      headRevision: releaseTip,
      targetName,
      suppressionRules: lintRun.suppressionRules,
    });
    if (breaks === null) {
      this.raiseDetectionNotRun(
        collector,
        targetName,
        'it has no surface reader',
        "Check the SDK's public API changes since the last release by hand, and release with a major version if one breaks.",
      );
    }
    return breaks ?? [];
  }

  /**
   * Raises `Breaking/DetectionNotRun` (Warning) because no single target could be chosen.
   *
   * @param collector - the run's collector.
   * @param repository - `owner/repo` of `origin`, or `null` when it has no usable address.
   * @param names - the targets whose `production_repo` names it.
   */
  private raiseNoTargetFinding(
    collector: DiagnosticCollector,
    repository: string | null,
    names: readonly string[],
  ): void {
    if (repository === null) {
      this.raiseDetectionNotRun(
        collector,
        null,
        `no target could be chosen: the '${originRemote}' remote has no usable address`,
        `Add an '${originRemote}' remote with the SDK repository's address, and set production_repo on exactly one target to it.`,
      );
      return;
    }
    const found = names.length === 0 ? 'none' : names.join(', ');
    this.raiseDetectionNotRun(
      collector,
      null,
      `no target could be chosen: exactly one target's production_repo must name ${repository}, and ${found} does`,
      `Set production_repo on exactly one target to ${repository} (origin's address) so breaks can be detected.`,
    );
  }

  /**
   * Raises `Breaking/DetectionNotRun` (Warning): an undetected break is never reported as none (F41).
   *
   * @param collector - the run's collector.
   * @param targetName - the target, or `null` when none could be chosen.
   * @param reason - why detection could not run.
   * @param fix - what the person can do about it.
   */
  private raiseDetectionNotRun(
    collector: DiagnosticCollector,
    targetName: string | null,
    reason: string,
    fix: string,
  ): void {
    const subject = targetName === null ? '' : ` for the ${targetName} target`;
    collector.add({
      code: 'Breaking/DetectionNotRun',
      severity: DiagnosticSeverity.warning,
      message: `Breaking-change detection did not run${subject}: ${reason}, so the next version is not bumped for any break.`,
      location: { spec: null, config: null, surface: null },
      target: targetName,
      fix,
    });
  }

  /**
   * Reads `owner/repo` from the `origin` remote.
   *
   * @param repositoryPath - the repository's root.
   * @returns the path of the remote's address, or `null` when there is no `origin` or its URL has no
   *   usable form.
   */
  private async readOriginRepository(repositoryPath: string): Promise<string | null> {
    const remoteUrl = await this.parts.gitRepositoryService.readRemoteUrl(
      repositoryPath,
      originRemote,
    );
    return remoteUrl === null ? null : (this.matchRemoteUrl(remoteUrl)?.[2] ?? null);
  }

  /**
   * Reads the repository's `release-please-config.json`.
   *
   * @param repositoryPath - the repository's root.
   * @param collector - receives the config's findings.
   * @returns the config.
   * @throws ReleaseFileInvalidException when the file is missing or invalid.
   */
  private async readConfig(
    repositoryPath: string,
    collector: DiagnosticCollector,
  ): Promise<IReleaseConfig> {
    const text = await this.readOptionalFile(join(repositoryPath, releaseConfigFileName));
    if (text === null) {
      throw new ReleaseFileInvalidException(releaseConfigFileName, 'the file does not exist');
    }
    return this.parts.releaseConfigService.read(text, releaseConfigFileName, collector);
  }

  /**
   * Reads the root package's version from the manifest.
   *
   * @param repositoryPath - the repository's root.
   * @returns the version, or `null` when there is no manifest or it has no root entry: a new SDK.
   * @throws ReleaseFileInvalidException when the manifest is invalid.
   */
  private async readCurrentVersion(repositoryPath: string): Promise<string | null> {
    const text = await this.readOptionalFile(join(repositoryPath, releaseManifestFileName));
    if (text === null) {
      return null;
    }
    const manifest = this.parts.releaseManifestService.read(text, releaseManifestFileName);
    return this.parts.releaseManifestService.findVersion(manifest, rootPackagePath);
  }

  /**
   * Reads a file that may not exist.
   *
   * @param path - the file.
   * @returns its text, or `null` when it does not exist.
   */
  private async readOptionalFile(path: string): Promise<string | null> {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  /**
   * Finds the web address the changelog's compare link points at.
   *
   * @param repositoryPath - the repository's root.
   * @returns `https://host/owner/repo`, from the `origin` remote.
   * @throws ReleaseRepositoryUrlException when there is no `origin` or its URL has no such form.
   */
  private async resolveRepositoryUrl(repositoryPath: string): Promise<string> {
    const remoteUrl = await this.parts.gitRepositoryService.readRemoteUrl(
      repositoryPath,
      originRemote,
    );
    const match = remoteUrl === null ? null : this.matchRemoteUrl(remoteUrl);
    if (remoteUrl === null || match === null) {
      throw new ReleaseRepositoryUrlException(remoteUrl);
    }
    return `https://${match[1] ?? ''}/${match[2] ?? ''}`;
  }

  /**
   * Matches a remote URL against the two forms git writes.
   *
   * @param remoteUrl - the remote's URL.
   * @returns the match, whose groups 1 and 2 are the host and `owner/repo`, or `null`.
   */
  private matchRemoteUrl(remoteUrl: string): RegExpExecArray | null {
    return scpLikeUrlPattern.exec(remoteUrl) ?? schemeUrlPattern.exec(remoteUrl);
  }

  /**
   * Takes the version rules from the config. `prerelease-type` is not a supported key (the config
   * reader refuses it), so a stable version moves to a pre-release with no type.
   *
   * @param config - the release config.
   * @returns the rules `VersionRulesService` reads.
   */
  private toVersionRules(config: IReleaseConfig): IVersionRules {
    return {
      versioning: config.versioning,
      prerelease: config.prerelease,
      prereleaseType: null,
      bumpMinorPreMajor: config.bumpMinorPreMajor,
      bumpPatchForMinorPreMajor: config.bumpPatchForMinorPreMajor,
      changelogCommitTypes: config.changelogSections
        .filter((section) => !section.hidden)
        .map((section) => section.type),
    };
  }
}
