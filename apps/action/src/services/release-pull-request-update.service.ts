import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  changelogFileName,
  type IBreakingChangeAcknowledgement,
  type IReleaseConfig,
  type IReleasePullRequestSource,
  releaseBranchChangesInfix,
  releaseBranchPrefix,
  pythonProjectManifestPath,
  ReleaseFileInvalidException,
  releaseConfigFileName,
  releaseManifestFileName,
  ReleasePullRequestService,
  releaseSourceBranch,
  releaseTagPrefix,
  rootPackagePath,
} from '@stainlex/release';
import { type IReviewRequest, productionRemote, ReviewRequestState } from '@stainlex/repo';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { IReleaseBranchFiles } from '../interfaces/i-release-branch-files.js';
import type { IReleaseModeParts } from '../interfaces/i-release-mode-parts.js';
import type { IReleaseRunContext } from '../interfaces/i-release-run-context.js';
import { CliReleaseFilesService } from './cli-release-files.service.js';
import { ReleaseBranchCheckService } from './release-branch-check.service.js';

/**
 * Keeps the release PR current (F38 "Release PR", "Overrides"; M6 task 591): plans it with 575's
 * `ReleasePullRequestService`, lands its files on its head branch fast-forward only, then opens or
 * updates it.
 *
 * @remarks
 * - **Where the files come from.** `release-please-config.json`, the manifest and `CHANGELOG.md` are
 *   read from the release branch, where the last release landed, and each `extra-files` entry from
 *   `next`'s tip, whose tree the head branch carries. Reading the config and manifest from the release
 *   branch is a stainlex choice, UNCONFIRMED: release-please's manifest reader is not pinned.
 * - **Which commits.** Those on `next` after the commit the last release PR was planned from, which
 *   its body records; without that record, after the release tag, with a Warning. See
 *   {@link resolveRangeStart}.
 * - **A plan that is `null`.** It means nothing to release, or an Error (such as
 *   `Release/ExtraFileMissing`) stopped it. Either way nothing is pushed or published; an Error is
 *   in the collector, so the run reports it and `fail_on` fails the job (task 591 ruling, 2026-11-14).
 * - **The head branch.** Landed with `BranchFilesService.pushFiles` from the exact `next` commit the
 *   plan read: a commit on top of the branch, never a force-push (P5). A branch that moved meanwhile
 *   raises `Release/HeadBranchMoved` (Error) and the PR is left as it is (task 591 ruling,
 *   2026-11-14).
 * - **Breaks.** `IReleaseBreakFinder` finds them from the surface at the manifest version's tag
 *   against `next` (a squash merge leaves the tag's tree as released), with the config's ignore
 *   rules, and they are passed to the plan as `source.breaks`. A target with no surface reader
 *   raises `Breaking/DetectionNotRun` (Warning) instead of a silent empty list. The detection is
 *   task 578's `ReleaseBreakDetectionService`.
 */
export class ReleasePullRequestUpdateService {
  /** Refuses a release branch holding commits `next` does not, so a merge never undoes them. */
  private readonly checks: ReleaseBranchCheckService;

  /** Moves a CLI to the module path of its version, and refuses one nobody could install. */
  private readonly cliFiles: CliReleaseFilesService;

  /**
   * @param parts - git, the release rules and the config reader.
   */
  constructor(private readonly parts: IReleaseModeParts) {
    this.checks = new ReleaseBranchCheckService(
      parts.gitBranchService,
      parts.releasePullRequestParts.titles,
    );
    this.cliFiles = new CliReleaseFilesService(parts);
  }

  /**
   * Plans, lands and publishes the release PR once.
   *
   * @param context - the repository, its target, the forge and the collector.
   * @returns once the PR is current, or once a finding stopped the run.
   * @throws ReleaseFileInvalidException when the release branch has no `release-please-config.json`,
   *   or it or the manifest is invalid.
   * @throws GitCommandFailedException when git cannot fetch, read or push.
   * @throws ForgeRequestFailedException when the forge refuses a call.
   */
  async updatePullRequest(context: IReleaseRunContext): Promise<void> {
    const { repositoryPath } = context;
    const { gitRepositoryService } = this.parts;
    await gitRepositoryService.fetch(repositoryPath, productionRemote);
    const remoteRef = `refs/remotes/${productionRemote}/`;
    const [sourceCommit, releaseCommit] = await Promise.all([
      gitRepositoryService.resolveRevision(repositoryPath, `${remoteRef}${releaseSourceBranch}`),
      gitRepositoryService.resolveRevision(
        repositoryPath,
        `${remoteRef}${context.target.releaseBranch}`,
      ),
    ]);
    const files = await this.readReleaseBranchFiles(context, releaseCommit);
    const isClean = await this.checks.isReleaseBranchClean(
      context,
      releaseCommit,
      sourceCommit,
      files.config.pullRequestTitlePattern,
    );
    if (isClean && (await this.cliFiles.isInstallable(context, sourceCommit))) {
      const source = await this.readSource(context, sourceCommit, files);
      await this.landAndPublish(context, source, releaseCommit);
    }
  }

  /**
   * Plans the release PR, lands its files on the head branch, and opens or updates it.
   *
   * @param context - the run's context.
   * @param source - what the PR is derived from.
   * @param releaseCommit - the release branch's tip the files were read at, which the head branch
   *   is made to contain.
   * @returns once the PR is current; without a write when the plan is `null` or the head branch
   *   moved (`Release/HeadBranchMoved`).
   */
  private async landAndPublish(
    context: IReleaseRunContext,
    source: IReleasePullRequestSource,
    releaseCommit: string,
  ): Promise<void> {
    const { repositoryPath, collector, host } = context;
    const service = new ReleasePullRequestService(host, this.parts.releasePullRequestParts);
    const plan = await service.planPullRequest(source, collector);
    if (plan === null) {
      return;
    }
    const outcome = await this.parts.branchFilesService.pushFiles({
      repositoryPath,
      sourceCommit: source.sourceCommit,
      requiredAncestor: releaseCommit,
      headBranch: plan.draft.head,
      files: await this.cliFiles.listFiles(context, source.sourceCommit, plan),
      message: { text: plan.draft.title, trailers: [] },
    });
    if (outcome.isRejected) {
      collector.add({
        code: 'Release/HeadBranchMoved',
        severity: DiagnosticSeverity.error,
        message: `'${plan.draft.head}' moved on ${productionRemote} while the release files were committed, so the push was refused, nothing was forced and the release PR was left as it is.`,
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: 'Run the release workflow again; it starts from the branch as it now stands.',
      });
      return;
    }
    await service.publishPullRequest(plan);
  }

  /**
   * Reads what the release PR is derived from.
   *
   * @param context - the run's context.
   * @param sourceCommit - `next`'s tip as fetched.
   * @param files - the release files, read at the release branch's tip the run pinned.
   * @returns the release files, `next`'s tip, the commits on `next` since the last release, the
   *   detected breaks and the branches.
   */
  private async readSource(
    context: IReleaseRunContext,
    sourceCommit: string,
    files: IReleaseBranchFiles,
  ): Promise<IReleasePullRequestSource> {
    const { repositoryPath, target } = context;
    const remoteBranches = await this.parts.branchFilesService.listRemoteBranches(repositoryPath);
    const releaseTag = this.formatReleaseTag(files);
    return {
      config: files.config,
      manifest: files.manifest,
      sourceCommit,
      commits:
        releaseTag === null
          ? []
          : await this.parts.conventionalCommitService.listCommitsSince(
              repositoryPath,
              sourceCommit,
              await this.resolveRangeStart(context, files, remoteBranches, sourceCommit),
            ),
      breaks: await this.findBreaks(context, releaseTag, sourceCommit),
      releaseBranch: target.releaseBranch,
      remoteBranches,
      reviewers: target.reviewers,
      repositoryUrl: context.repositoryUrl,
      changelog: files.changelog,
      extraFiles: await this.readFiles(
        repositoryPath,
        sourceCommit,
        files.config.extraFiles.map((entry) => (typeof entry === 'string' ? entry : entry.path)),
      ),
      implicitFiles: await this.readImplicitFiles(repositoryPath, sourceCommit, files.config),
    };
  }

  /**
   * Reads the config, the manifest and `CHANGELOG.md` from the release branch, at the tip the run
   * pinned.
   *
   * @throws ReleaseFileInvalidException when the branch has no config, or it or the manifest is
   *   invalid.
   */
  private async readReleaseBranchFiles(
    context: IReleaseRunContext,
    releaseRef: string,
  ): Promise<IReleaseBranchFiles> {
    const { repositoryPath, target, collector } = context;
    const { history } = this.parts.gitRepositoryService;
    const configText = await history.readFileAt(repositoryPath, releaseRef, releaseConfigFileName);
    if (configText === null) {
      throw new ReleaseFileInvalidException(
        releaseConfigFileName,
        `the file does not exist on ${target.releaseBranch}${this.cliFiles.toSetupHint(target)}`,
      );
    }
    const manifestText = await history.readFileAt(
      repositoryPath,
      releaseRef,
      releaseManifestFileName,
    );
    const { manifests } = this.parts.releasePullRequestParts;
    const manifest =
      manifestText === null ? null : manifests.read(manifestText, releaseManifestFileName);
    return {
      config: this.parts.releaseConfigService.read(configText, releaseConfigFileName, collector),
      manifest,
      currentVersion: manifest === null ? null : manifests.findVersion(manifest, rootPackagePath),
      changelog: await history.readFileAt(repositoryPath, releaseRef, changelogFileName),
    };
  }

  /**
   * Asks the break finder for the breaks since the last release.
   *
   * @param context - the run's context: the repository, the target and the collector.
   * @param releaseTag - the manifest version's tag, the surface's base; `null` before a first release.
   * @param sourceCommit - `next`'s tip, the surface's head.
   * @returns the breaks; empty, with `Breaking/DetectionNotRun` (Warning) naming the target, when the
   *   target has no surface reader, so an undetected break is never reported as none (F41).
   */
  private async findBreaks(
    context: IReleaseRunContext,
    releaseTag: string | null,
    sourceCommit: string,
  ): Promise<readonly IBreakingChangeAcknowledgement[]> {
    const { repositoryPath, target, collector } = context;
    const isTagMissing =
      releaseTag !== null &&
      (await this.parts.gitBranchService.findTip(repositoryPath, `refs/tags/${releaseTag}`)) ===
        null;
    if (isTagMissing) {
      collector.add({
        code: 'Breaking/DetectionNotRun',
        severity: DiagnosticSeverity.warning,
        message: `Breaking-change detection did not run for the ${target.name} target: the repository has no tag ${releaseTag} for the manifest's version, so there is no released surface to compare with; the release PR lists no breaks and its version is not bumped for any.`,
        location: { spec: null, config: null, surface: null },
        target: target.name,
        fix: `Create the tag ${releaseTag} at the commit that released it (a release run that failed after the merge leaves it missing), or check the public API changes since that release by hand.`,
      });
      return [];
    }
    const breaks = await this.parts.releaseBreakFinder.findBreaks({
      repositoryPath,
      baseRevision: releaseTag,
      headRevision: sourceCommit,
      targetName: target.name,
      suppressionRules: target.suppressionRules,
    });
    if (breaks !== null) {
      return breaks;
    }
    collector.add({
      code: 'Breaking/DetectionNotRun',
      severity: DiagnosticSeverity.warning,
      message: `Breaking-change detection did not run for the ${target.name} target: it has no surface reader, so the release PR lists no breaks and its version is not bumped for any.`,
      location: { spec: null, config: null, surface: null },
      target: target.name,
      fix: `Check the ${target.name} SDK's public API changes since the last release by hand, and set a major version in the release PR title if one breaks.`,
    });
    return [];
  }

  /**
   * Names the tag of the manifest's version, as `include-v-in-tag` writes it.
   *
   * @param files - the release files.
   * @returns the tag, such as `v1.3.0`, or `null` when the manifest holds no version.
   */
  private formatReleaseTag(files: IReleaseBranchFiles): string | null {
    const prefix = files.config.includeVInTag ? releaseTagPrefix : '';
    return files.currentVersion === null ? null : `${prefix}${files.currentVersion}`;
  }

  /**
   * Picks where the commits since the last release start.
   *
   * @param context - the run's context.
   * @param files - the release files, with the manifest's version set.
   * @param remoteBranches - the remote's branches, where the released PR's head may still be.
   * @param sourceCommit - `next`'s tip, which the recorded commit must be in.
   * @returns the revision the list starts after: the `next` commit the merged release PR of the
   *   manifest's version was planned from, as its body records, so a squash merge (whose tag `next`
   *   never contains) and a merge commit list the same commits. Without that record, the release
   *   tag, with `Release/PlannedFromCommitMissing` (Warning); with a record the clone lacks or `next`
   *   does not contain (a rewritten `next`), the tag too, with `Release/PlannedFromCommitUnreachable`
   *   (Warning). A stainlex mechanism, UNCONFIRMED against Stainless (task 591 fix rounds 1 and 2).
   */
  private async resolveRangeStart(
    context: IReleaseRunContext,
    files: IReleaseBranchFiles,
    remoteBranches: readonly string[],
    sourceCommit: string,
  ): Promise<string> {
    const version = files.currentVersion ?? '';
    const tag = this.formatReleaseTag(files) ?? '';
    const released = await this.findReleasedRequest(context, files, remoteBranches);
    const { titles } = this.parts.releasePullRequestParts;
    const plannedFrom = released === null ? null : titles.readPlannedFromCommit(released.body);
    if (plannedFrom === null) {
      context.collector.add({
        code: 'Release/PlannedFromCommitMissing',
        severity: DiagnosticSeverity.warning,
        message: `No merged release PR for ${version} records the ${releaseSourceBranch} commit it was planned from, so the commits are listed from the tag ${tag}; if that release was squash-merged, ${releaseSourceBranch} does not contain the tag and released commits are listed again.`,
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: "Check the release PR's changelog; every release PR stainlex opens records the commit, so the next release starts from it.",
      });
      return tag;
    }
    if (await this.isOnSource(context.repositoryPath, plannedFrom, sourceCommit)) {
      return plannedFrom;
    }
    context.collector.add({
      code: 'Release/PlannedFromCommitUnreachable',
      severity: DiagnosticSeverity.warning,
      message: `The merged release PR for ${version} records ${plannedFrom} as the ${releaseSourceBranch} commit it was planned from, but ${releaseSourceBranch} does not contain it (it was rewritten, or the commit is gone), so the commits are listed from the tag ${tag}; released commits may be listed again.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Check the release PR's changelog; ${releaseSourceBranch} should only ever fast-forward.`,
    });
    return tag;
  }

  /**
   * Tells whether the clone holds a commit and `next`'s tip contains it.
   *
   * @param repositoryPath - the clone.
   * @param commit - the recorded commit, a 40-hex sha.
   * @param sourceCommit - `next`'s tip.
   * @returns `false` when the commit is missing from the clone or not an ancestor of the tip.
   */
  private async isOnSource(
    repositoryPath: string,
    commit: string,
    sourceCommit: string,
  ): Promise<boolean> {
    const branches = this.parts.gitBranchService;
    const isHeld = (await branches.findTip(repositoryPath, commit)) !== null;
    return isHeld && branches.isAncestor(repositoryPath, commit, sourceCommit);
  }

  /**
   * Finds the merged release PR that released the manifest's version, by the version in its title.
   *
   * @param context - the run's context.
   * @param files - the release files: the title pattern and the manifest's version.
   * @param remoteBranches - the remote's branches.
   * @returns the PR, or `null` when the forge holds none (an adopted repository's last release).
   *   When several match (a release reverted and merged again, or one per head branch), the one
   *   with the greatest number, the pinned `pull-request` schema's `number`, which GitHub assigns in
   *   creation order, so the choice among the listed PRs never depends on their order. Which PRs
   *   are listed is one page of 100 per head branch in the forge's default order (GitHub's is
   *   newest first, UNCONFIRMED), so a head with more than 100 PRs may hide an older match.
   */
  private async findReleasedRequest(
    context: IReleaseRunContext,
    files: IReleaseBranchFiles,
    remoteBranches: readonly string[],
  ): Promise<IReviewRequest | null> {
    const { releaseBranch } = context.target;
    const prefix = `${releaseBranchPrefix}${releaseBranch}--`;
    const defaultHead = `${releaseBranchPrefix}${releaseBranch}${releaseBranchChangesInfix}${releaseSourceBranch}`;
    const heads = [
      ...new Set([...remoteBranches.filter((branch) => branch.startsWith(prefix)), defaultHead]),
    ];
    const listed = await Promise.all(heads.map((head) => context.host.listReviewRequests(head)));
    const { titles } = this.parts.releasePullRequestParts;
    const released = listed
      .flat()
      .filter(
        (request) =>
          request.state === ReviewRequestState.merged &&
          request.base === releaseBranch &&
          titles.readReleasedVersion(request.title, files.config.pullRequestTitlePattern) ===
            files.currentVersion,
      )
      .sort((left, right) => Number(right.id) - Number(left.id));
    return released[0] ?? null;
  }

  /**
   * Reads each of the paths from `next`'s tip; a missing one is left out, so the planner raises
   * `Release/ExtraFileMissing` for a listed `extra-files` entry.
   */
  private async readFiles(
    repositoryPath: string,
    sourceCommit: string,
    paths: readonly string[],
  ): Promise<IOutputFile[]> {
    const files: IOutputFile[] = [];
    for (const path of paths) {
      const content = await this.parts.gitRepositoryService.history.readFileAt(
        repositoryPath,
        sourceCommit,
        path,
      );
      if (content !== null) {
        files.push({ path, content });
      }
    }
    return files;
  }

  /**
   * Reads the files the release type bumps with no `extra-files` entry (task 597-Q) from `next`'s
   * tip, a python project's `version.py` files among them, found in the clone's whole tree (597-R).
   */
  private async readImplicitFiles(
    repositoryPath: string,
    sourceCommit: string,
    config: IReleaseConfig,
  ): Promise<IOutputFile[]> {
    const [pyproject] = await this.readFiles(repositoryPath, sourceCommit, [
      pythonProjectManifestPath,
    ]);
    const paths = this.parts.releasePullRequestParts.implicitFiles.listCandidatePaths(
      config.releaseType,
      pyproject?.content ?? null,
      await this.parts.gitRepositoryService.pathHistory.listFilesAt(repositoryPath, sourceCommit),
    );
    return this.readFiles(repositoryPath, sourceCommit, paths);
  }
}
