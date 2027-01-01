import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IReviewRequest, IReviewRequestHost } from '@stainlex/repo';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  defaultReleaseFileFormat,
  releaseManifestFileName,
  rootPackagePath,
} from '../constants/release-files.constant.js';
import {
  changedDefaultsListHeading,
  changelogFileName,
  changelogTitle,
  computedVersionMarker,
  detectedBreaksHeading,
  missingBreakReason,
  plannedFromLabel,
  releaseBranchChangesInfix,
  releaseBranchPrefix,
  releaseSourceBranch,
} from '../constants/release-pull-request.constant.js';
import type { IReleasePullRequestParts } from '../interfaces/i-release-pull-request-parts.js';
import type { IReleasePullRequestPlan } from '../interfaces/i-release-pull-request-plan.js';
import type { IReleasePullRequestSource } from '../interfaces/i-release-pull-request-source.js';
import type { IVersionRules } from '../interfaces/i-version-rules.js';
import { sumChangedDefaults } from './changed-defaults.function.js';

/**
 * Keeps one release PR open from `next` to the release branch, at the next version and with its
 * changelog section (F38; release workflow observed, §3).
 *
 * @remarks
 * Two steps, because a forge opens a PR only from a branch that exists: `planPullRequest` decides
 * the version and renders the head branch's files and the PR, the caller commits and pushes those
 * files to `draft.head`, then `publishPullRequest` opens or updates the PR.
 *
 * - **Head branch.** An existing `release-please--branches--<release branch>--*` branch is reused
 *   (the first in ordinal order when several exist), else `release-please--branches--<release
 *   branch>--changes--next`, the observed name for base `main`; for another base it is UNCONFIRMED.
 * - **Title and body.** The title is the config's `pull-request-title-pattern` with the version; the
 *   body is the config's `pull-request-header`, `---`, the changelog section, then the detected breaks
 *   with their reasons. The header, rule and section order is observed (`an-py` #1344); the spacing
 *   and the break list are stainlex's (UNCONFIRMED). Stainless's footer is not reproduced.
 * - **Detected breaks.** A break F41 detected makes the bump breaking whatever the commits say:
 *   major from `1.0.0`, minor before it under `bump-minor-pre-major` (F38). The changelog is not
 *   changed by it; the break is listed in the body.
 * - **Changed defaults.** A timeout or retry default that a generated commit changed has a line in the body and never
 *   raises the version (D273). The commit's message is where the release reads it: the repository holds no SDK model.
 * - **Title override.** `ReleaseTitleService` decides whether a person's edit to the title sets the
 *   version; the branch and body are then rendered at it. The body's last line records the computed
 *   version that decision reads.
 * - **Extra files.** Every file `extra-files` lists must be supplied: a missing one raises
 *   `Release/ExtraFileMissing` (Error) and nothing is planned, so no PR opens with it unbumped. A
 *   supplied file the config does not list raises `Release/ExtraFileNotListed` (Note) and is left out.
 * - **Implicit version files.** The files release-please bumps for the `release-type` with no
 *   `extra-files` entry (`pyproject.toml`, `package.json` and the rest, task 597-Q) are bumped from
 *   `source.implicitFiles` by `ImplicitVersionFilesService`; one that is not supplied is skipped.
 * - **Reviewers.** `codeflow.reviewers` the PR does not already ask are requested on every publish,
 *   so a request that failed after the PR opened is retried by the next run, and a reviewer already
 *   asked is not pinged again. GitHub drops a reviewer from the list once they review, so that
 *   person is asked again on the next run (UNCONFIRMED whether Stainless did).
 *   The observed repositories assign review through `.github/CODEOWNERS` instead; the mapping of the
 *   key to either is UNCONFIRMED (F38 note of 2026-11-11).
 */
export class ReleasePullRequestService {
  /**
   * @param host - the forge that holds the PR.
   * @param parts - the version rules and the release-file writers.
   */
  constructor(
    private readonly host: IReviewRequestHost,
    private readonly parts: IReleasePullRequestParts,
  ) {}

  /**
   * Decides the release and renders what its head branch and PR carry.
   *
   * @param source - the release files, the commits on `next`, the breaks and the branches.
   * @param collector - receives `Release/ExtraFileMissing` (Error), the title diagnostics of
   *   `ReleaseTitleService`, and `Release/ExtraFileNotUpdated` (Warning) from the extra files.
   * @returns the plan; `null`, with no forge call, when no commit would reach the changelog (nothing
   *   to release) or a listed extra file is missing (the Error says which).
   * @throws VersionInvalidException when the manifest's version cannot be read.
   */
  async planPullRequest(
    source: IReleasePullRequestSource,
    collector: DiagnosticCollector,
  ): Promise<IReleasePullRequestPlan | null> {
    const currentVersion = this.findCurrentVersion(source);
    const computedVersion = this.parts.versions.resolveNextVersion(
      currentVersion,
      this.parts.versions.applyDetectedBreaks(source.commits, source.breaks),
      this.toVersionRules(source),
    );
    if (computedVersion === null || this.reportMissingExtraFiles(source, collector) > 0) {
      return null;
    }
    this.reportUnlistedExtraFiles(source, collector);
    const head = this.resolveHeadBranch(source);
    const openRequest = await this.host.findReviewRequest(head, source.releaseBranch);
    const version =
      openRequest === null
        ? computedVersion
        : this.parts.titles.resolveTitleVersion(
            openRequest,
            {
              titlePattern: source.config.pullRequestTitlePattern,
              computedVersion,
              currentVersion,
            },
            collector,
          );
    const section = this.parts.changelog.writeSection({
      version,
      previousVersion: currentVersion,
      repositoryUrl: source.repositoryUrl,
      includeVInTag: source.config.includeVInTag,
      sections: source.config.changelogSections,
      commits: source.commits,
    });
    return {
      version,
      openRequest,
      draft: {
        head,
        base: source.releaseBranch,
        title: this.parts.titles.formatTitle(source.config.pullRequestTitlePattern, version),
        body: this.formatBody(source, section, computedVersion),
      },
      files: this.renderFiles(source, section, version, collector),
      reviewers: source.reviewers,
    };
  }

  /**
   * Opens the planned PR or updates the open one's title and body, then asks the configured
   * reviewers it does not ask yet.
   *
   * @param plan - what `planPullRequest` decided; its head branch is pushed already.
   * @returns the PR as the forge held it after the open or update, before the reviewer request.
   * @remarks
   * An open PR whose title and body already match is not updated, so a rerun on unchanged state
   * writes nothing. On GitHub each update is a `pull_request` `edited` event, which starts the
   * release workflow again; skipping the no-op update ends that loop.
   */
  async publishPullRequest(plan: IReleasePullRequestPlan): Promise<IReviewRequest> {
    const { openRequest, draft } = plan;
    const isCurrent =
      openRequest !== null && openRequest.title === draft.title && openRequest.body === draft.body;
    let request: IReviewRequest;
    if (openRequest === null) {
      request = await this.host.openReviewRequest(draft);
    } else if (isCurrent) {
      request = openRequest;
    } else {
      request = await this.host.updateReviewRequest(openRequest.id, draft);
    }
    const missingReviewers = plan.reviewers.filter(
      (reviewer) => !request.reviewers.includes(reviewer),
    );
    if (missingReviewers.length > 0) {
      await this.host.requestReviewers(request.id, missingReviewers);
    }
    return request;
  }

  /**
   * Raises `Release/ExtraFileMissing` (Error) for each file `extra-files` lists that the source
   * does not supply.
   *
   * @param source - the release source.
   * @param collector - the run's collector.
   * @returns how many are missing.
   */
  private reportMissingExtraFiles(
    source: IReleasePullRequestSource,
    collector: DiagnosticCollector,
  ): number {
    const missingPaths = source.config.extraFiles
      .map((entry) => (typeof entry === 'string' ? entry : entry.path))
      .filter((path) => !source.extraFiles.some((file) => file.path === path));
    for (const path of missingPaths) {
      collector.add({
        code: 'Release/ExtraFileMissing',
        severity: DiagnosticSeverity.error,
        message: `'${path}' is listed in extra-files but was not found, so its version cannot be bumped and no release PR is planned.`,
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: `Add '${path}' to the repository or remove it from extra-files.`,
      });
    }
    return missingPaths.length;
  }

  /**
   * Raises `Release/ExtraFileNotListed` (Note) for each supplied file `extra-files` does not list:
   * it is left out of the release, as the config says.
   *
   * @param source - the release source.
   * @param collector - the run's collector.
   */
  private reportUnlistedExtraFiles(
    source: IReleasePullRequestSource,
    collector: DiagnosticCollector,
  ): void {
    const listedPaths = source.config.extraFiles.map((entry) =>
      typeof entry === 'string' ? entry : entry.path,
    );
    for (const file of source.extraFiles.filter(
      (supplied) => !listedPaths.includes(supplied.path),
    )) {
      collector.add({
        code: 'Release/ExtraFileNotListed',
        severity: DiagnosticSeverity.note,
        message: `'${file.path}' was supplied as an extra file but extra-files does not list it, so its version is left unchanged.`,
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: `List '${file.path}' in extra-files if its version should follow the release.`,
      });
    }
  }

  /**
   * Maps the config to the settings the version rules read.
   *
   * @param source - the release source.
   * @returns the rules; the config carries no `prerelease-type` (refused when read), so it is `null`.
   */
  private toVersionRules(source: IReleasePullRequestSource): IVersionRules {
    const { config } = source;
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

  /**
   * Picks the head branch.
   *
   * @param source - the release source.
   * @returns the first existing `release-please--branches--<base>--` branch in ordinal order, else
   *   `release-please--branches--<base>--changes--next`.
   */
  private resolveHeadBranch(source: IReleasePullRequestSource): string {
    const prefix = `${releaseBranchPrefix}${source.releaseBranch}--`;
    const [existing] = source.remoteBranches
      .filter((branch) => branch.startsWith(prefix))
      .sort((left, right) => (left < right ? -1 : Number(left > right)));
    return (
      existing ??
      `${releaseBranchPrefix}${source.releaseBranch}${releaseBranchChangesInfix}${releaseSourceBranch}`
    );
  }

  /**
   * Reads the root package's version from the manifest.
   *
   * @param source - the release source.
   * @returns the version, or `null` when there is no manifest or it has no root package.
   */
  private findCurrentVersion(source: IReleasePullRequestSource): string | null {
    return source.manifest === null
      ? null
      : this.parts.manifests.findVersion(source.manifest, rootPackagePath);
  }

  /**
   * Writes the PR's body.
   *
   * @param source - the release source, for the header and the breaks.
   * @param section - the changelog section.
   * @param computedVersion - recorded in the hidden last line.
   * @returns the header, `---`, the section, the breaks and the changed defaults when there are any, and the hidden line.
   */
  private formatBody(
    source: IReleasePullRequestSource,
    section: string,
    computedVersion: string,
  ): string {
    const blocks = [`${source.config.pullRequestHeader}\n---`, section];
    if (source.breaks.length > 0) {
      const lines = source.breaks.map(
        (detected) => `* \`${detected.symbol}\`: ${detected.reason ?? missingBreakReason}`,
      );
      blocks.push([detectedBreaksHeading, '', ...lines].join('\n'));
    }
    const defaults = sumChangedDefaults(source.commits);
    if (defaults.length > 0) {
      const lines = defaults.map(
        ({ name, from, to }) => `* changed default \`${name}\`: ${from} to ${to}`,
      );
      blocks.push([changedDefaultsListHeading, '', ...lines].join('\n'));
    }
    blocks.push(
      `<!-- ${computedVersionMarker} ${computedVersion} ${plannedFromLabel} ${source.sourceCommit} -->`,
    );
    return blocks.join('\n\n');
  }

  /**
   * Renders the head branch's release files at a version.
   *
   * @param source - the release source.
   * @param section - the changelog section at the version.
   * @param version - the version the files carry.
   * @param collector - receives the extra files' warnings.
   * @returns `CHANGELOG.md` with the section first under its title and one blank line before the
   *   older sections (release workflow observed, §4), the manifest, and each extra file supplied.
   */
  private renderFiles(
    source: IReleasePullRequestSource,
    section: string,
    version: string,
    collector: DiagnosticCollector,
  ): IOutputFile[] {
    const manifest = source.manifest ?? { entries: [], format: defaultReleaseFileFormat };
    const current = source.changelog ?? '';
    const older = (
      current.startsWith(changelogTitle) ? current.slice(changelogTitle.length) : current
    ).trimStart();
    const changelog = `${changelogTitle}\n\n${section}\n${older === '' ? '' : `\n${older}`}`;
    const implicitFiles = this.parts.implicitFiles.update(
      source.config.releaseType,
      source.implicitFiles,
      version,
    );
    return [
      { path: changelogFileName, content: changelog },
      {
        path: releaseManifestFileName,
        content: this.parts.manifests.write(
          this.parts.manifests.withVersion(manifest, rootPackagePath, version),
        ),
      },
      ...this.renderExtraFiles(source, version, implicitFiles, collector),
    ];
  }

  /**
   * Renders the files the release type bumps with no `extra-files` entry, then each extra file.
   *
   * @param source - the release source.
   * @param version - the version the files carry.
   * @param implicitFiles - the implicit files at the version.
   * @param collector - receives the extra files' warnings.
   * @returns the implicit files `extra-files` does not list, and each extra file supplied. A file in
   *   both is bumped by the implicit update first and the entry's second, as release-please merges
   *   the updates of one path in order (`updaters/composite.ts:44@ea20bc26`).
   */
  private renderExtraFiles(
    source: IReleasePullRequestSource,
    version: string,
    implicitFiles: readonly IOutputFile[],
    collector: DiagnosticCollector,
  ): IOutputFile[] {
    const listedPaths = source.config.extraFiles.map((entry) =>
      typeof entry === 'string' ? entry : entry.path,
    );
    const extraFiles = source.config.extraFiles.flatMap((entry) => {
      const path = typeof entry === 'string' ? entry : entry.path;
      const supplied = source.extraFiles.find((file) => file.path === path);
      const bumped = implicitFiles.find((file) => file.path === path);
      return supplied === undefined
        ? []
        : [
            {
              path,
              content: this.parts.extraFiles.update(
                entry,
                bumped?.content ?? supplied.content,
                version,
                collector,
              ),
            },
          ];
    });
    return [...implicitFiles.filter((file) => !listedPaths.includes(file.path)), ...extraFiles];
  }
}
