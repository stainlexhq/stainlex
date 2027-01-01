import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import { integratedBranchPrefix } from '../constants/config-branch.constant.js';
import {
  generatedBranch,
  generatedCommitTrailerKey,
} from '../constants/generated-commit.constant.js';
import type { IConfigBranchResolution } from '../interfaces/i-config-branch-resolution.js';
import type { IConflictedFile } from '../interfaces/i-conflicted-file.js';
import type { IConflictedPick } from '../interfaces/i-conflicted-pick.js';
import type { IConflictResolution } from '../interfaces/i-conflict-resolution.js';
import type { IConflictResolver } from '../interfaces/i-conflict-resolver.js';
import type { IIntegrationChainParts } from '../interfaces/i-integration-chain-parts.js';
import type { IIntegrationChainRequest } from '../interfaces/i-integration-chain-request.js';
import type { ConflictResolutionService } from './conflict-resolution.service.js';

/**
 * Settles a conflict on the integrated branch: with the AST merge, and, in a run that merges a
 * config branch `<B>`, else with the resolution a human already made of the same conflict on
 * `integrated/<B>` (F37 acceptance 4), so it is not asked for twice.
 *
 * @remarks
 * Git's rerere stays off and nothing is recorded (ON-59): the resolution is read from the branch the
 * user merges in this very run, and is used for a whole pick or not at all. It is used only when:
 * - `<B>` contains `integrated/<B>`, which nothing was merged into since it left the parent;
 * - each conflicting file has byte for byte the three versions the human had: the older generated
 *   file, the file with the custom code, and the newer generated file;
 * - no commit on the parent touched one of these files since `<B>` left it, not even to change it
 *   and back, so a later fix or a later deletion is never undone;
 * - the custom-code invariant holds for the human's result, so no code moved to, or was lost in,
 *   another file;
 * - no line the human wrote, one that neither side has, was deleted anywhere on the parent since.
 *
 * What lands is then the parent's own file as it is now, the generator's new text, and lines the
 * parent never deleted after the human wrote them: code the parent deleted cannot come back
 * (ON-63, ON-64). Any doubt opens the conflict review, as without a config branch. The pick still
 * passes post-merge vetting and the invariant. Stainlex-own, UNCONFIRMED against Stainless.
 */
export class ConfigBranchResolutionService {
  /**
   * @param parts - reads the branches and compares custom code.
   * @param conflictResolution - the AST merge, always tried first.
   */
  constructor(
    private readonly parts: Pick<IIntegrationChainParts, 'git' | 'branches' | 'invariant'>,
    private readonly conflictResolution: ConflictResolutionService,
  ) {}

  /**
   * Makes the resolver for one integration.
   *
   * @param request - the clone, its target and integrated branch, and the config branch the run
   *   merges, if any.
   * @param collector - receives what the AST merge reports whether or not a pick lands.
   * @returns the resolver the cherry-pick calls.
   */
  createResolver(
    request: IIntegrationChainRequest,
    collector: DiagnosticCollector,
  ): IConflictResolver {
    const astResolver = this.conflictResolution.createResolver(request.target, collector);
    const { mergedConfigBranch } = request;
    if (mergedConfigBranch === undefined) {
      return astResolver;
    }
    return {
      canResolve: () => true,
      resolve: async (pick): Promise<IConflictResolution | null> => {
        const isCovered = pick.files.every(({ path }) => astResolver.canResolve(path));
        const merged = isCovered ? await astResolver.resolve(pick) : null;
        return merged ?? this.reuseResolution(request, mergedConfigBranch, pick);
      },
    };
  }

  /**
   * Takes a pick's conflicting files from `integrated/<B>`, when every condition of this class holds.
   *
   * @param request - the clone, its target and its integrated branch.
   * @param configBranch - `<B>`.
   * @param pick - the unmerged files in their three versions.
   * @returns the human's text of each file, and the note; `null` when any condition fails.
   */
  private async reuseResolution(
    request: IIntegrationChainRequest,
    configBranch: string,
    { files }: IConflictedPick,
  ): Promise<IConflictResolution | null> {
    const resolution = await this.findResolution(request, configBranch);
    if (resolution === null) {
      return null;
    }
    const { repositoryPath } = request;
    const mergedByPath = await this.readResolvedFiles(repositoryPath, resolution, files);
    if (
      mergedByPath === null ||
      !(await this.isStillValid(repositoryPath, resolution, files, mergedByPath))
    ) {
      return null;
    }
    return { mergedByPath, notes: [this.describeReuse(request, configBranch, files)] };
  }

  /**
   * Finds what `integrated/<B>` started from and ended with.
   *
   * @param request - the clone and its integrated branch, `<B>`'s parent.
   * @param configBranch - `<B>`.
   * @returns the commits; `null` when a branch is missing, `<B>` lacks `integrated/<B>`'s tip (its
   *   merge is refused too), something was merged into `integrated/<B>` since its fork, or a
   *   generated commit cannot be found.
   */
  private async findResolution(
    request: IIntegrationChainRequest,
    configBranch: string,
  ): Promise<IConfigBranchResolution | null> {
    const { repositoryPath, integratedBranch } = request;
    const { branches, git } = this.parts;
    const [parentTip, resolved] = await Promise.all([
      branches.findTip(repositoryPath, `refs/heads/${integratedBranch}`),
      branches.findTip(repositoryPath, `refs/heads/${integratedBranchPrefix}${configBranch}`),
    ]);
    if (parentTip === null || resolved === null) {
      return null;
    }
    const fork = await git.history.findMergeBase(repositoryPath, parentTip, resolved);
    if (fork === null || !(await this.isTraceable(repositoryPath, configBranch, fork, resolved))) {
      return null;
    }
    const [previousGenerated, newGenerated] = await Promise.all([
      this.findCarriedCommit(repositoryPath, fork),
      this.findCarriedCommit(repositoryPath, resolved),
    ]);
    return previousGenerated === null || newGenerated === null
      ? null
      : { fork, previousGenerated, newGenerated, resolved, parentTip };
  }

  /**
   * Tells whether everything `integrated/<B>` did since its fork is its own, and part of `<B>`.
   *
   * @param repositoryPath - the clone's working directory.
   * @param configBranch - `<B>`.
   * @param fork - the parent's commit `integrated/<B>` left.
   * @param resolved - `integrated/<B>`'s tip.
   * @returns whether `<B>` contains that tip and no commit since the fork is a merge. A merge of the
   *   parent would move the fork to that newer parent commit, and what the parent deleted before it
   *   would go unseen (so `isLinearSince`, which allows it, is not enough).
   */
  private async isTraceable(
    repositoryPath: string,
    configBranch: string,
    fork: string,
    resolved: string,
  ): Promise<boolean> {
    const { branches } = this.parts;
    const configTip = await branches.findTip(repositoryPath, `refs/heads/${configBranch}`);
    if (configTip === null || !(await branches.isAncestor(repositoryPath, resolved, configTip))) {
      return false;
    }
    const ownCommits = await branches.listCommitsMissingFrom(repositoryPath, resolved, fork);
    return ownCommits.every(({ parents }) => parents.length <= 1);
  }

  /**
   * Finds the generated commit an integrated commit carries, as the queue's base is found (ON-37).
   *
   * @param repositoryPath - the clone's working directory.
   * @param integratedCommit - the integrated commit.
   * @returns the commit, or `null` when there is none or the one named is not in the repository.
   */
  private async findCarriedCommit(
    repositoryPath: string,
    integratedCommit: string,
  ): Promise<string | null> {
    const { history } = this.parts.git;
    const carried =
      (await history.findNewestTrailerValue(
        repositoryPath,
        integratedCommit,
        generatedCommitTrailerKey,
      )) ??
      (await history.findMergeBase(
        repositoryPath,
        integratedCommit,
        `refs/heads/${generatedBranch}`,
      ));
    return carried === null ? null : this.parts.branches.findTip(repositoryPath, carried);
  }

  /**
   * Reads each conflicting file's resolved text, when the human had exactly its three versions.
   *
   * @param repositoryPath - the clone's working directory.
   * @param resolution - what `integrated/<B>` started from and ended with.
   * @param files - the unmerged files.
   * @returns each resolved text by path; `null` when any version differs, or a result is gone or is not
   *   UTF-8 text.
   */
  private async readResolvedFiles(
    repositoryPath: string,
    resolution: IConfigBranchResolution,
    files: readonly IConflictedFile[],
  ): Promise<ReadonlyMap<string, string> | null> {
    const { previousGenerated, fork, newGenerated, resolved } = resolution;
    const mergedByPath = new Map<string, string>();
    for (const { path, base, ours, theirs } of files) {
      const [seenBase, seenOurs, seenTheirs, result] = await Promise.all(
        [previousGenerated, fork, newGenerated, resolved].map((commit) =>
          this.parts.git.history.readFileAt(repositoryPath, commit, path),
        ),
      );
      const isSameConflict = seenBase === base && seenOurs === ours && seenTheirs === theirs;
      // A file that is not UTF-8 would not be staged byte for byte.
      if (!isSameConflict || typeof result !== 'string' || result.includes('\uFFFD')) {
        return null;
      }
      mergedByPath.set(path, result);
    }
    return mergedByPath;
  }

  /**
   * Tells whether nothing that happened since speaks against the human's result.
   *
   * @param repositoryPath - the clone's working directory.
   * @param resolution - what `integrated/<B>` started from and ended with.
   * @param files - the unmerged files.
   * @param mergedByPath - each file's resolved text.
   * @returns whether the parent left the files alone, the custom code of every file survived on
   *   `integrated/<B>`, and no line the human wrote was deleted on the parent since.
   */
  private async isStillValid(
    repositoryPath: string,
    resolution: IConfigBranchResolution,
    files: readonly IConflictedFile[],
    mergedByPath: ReadonlyMap<string, string>,
  ): Promise<boolean> {
    const { fork, previousGenerated, newGenerated, resolved, parentTip } = resolution;
    const { pathHistory } = this.parts.git;
    const resolvedPaths = files.map(({ path }) => path);
    if (await pathHistory.isChangedSince(repositoryPath, fork, parentTip, resolvedPaths)) {
      return false;
    }
    const { violations } = await this.parts.invariant.compare({
      repositoryPath,
      previousGenerated,
      previousIntegrated: fork,
      newGenerated,
      newIntegrated: resolved,
      releaseManagedPaths: [],
      resolvedPaths,
    });
    if (violations.length > 0) {
      return false;
    }
    const writtenLines = files.flatMap((file) =>
      this.listWrittenLines(file, mergedByPath.get(file.path) ?? ''),
    );
    const removedLines = await pathHistory.listRemovedLines(repositoryPath, fork, parentTip);
    return removedLines !== null && !writtenLines.some((line) => removedLines.has(line));
  }

  /**
   * Lists the lines of a resolved file that the human wrote: neither side has them.
   *
   * @param file - the file's versions.
   * @param resolvedText - its resolved text.
   * @returns the lines, trimmed, blank ones left out.
   */
  private listWrittenLines(file: IConflictedFile, resolvedText: string): readonly string[] {
    const toLines = (text: string): string[] => text.split('\n').map((line) => line.trim());
    const known = new Set([...toLines(file.ours), ...toLines(file.theirs)]);
    return toLines(resolvedText).filter((line) => line !== '' && !known.has(line));
  }

  /**
   * Builds the Note that an earlier resolution was used.
   *
   * @param request - the target and the integrated branch.
   * @param configBranch - `<B>`.
   * @param files - the files that were settled.
   * @returns `Repo/ResolutionReplayed`.
   */
  private describeReuse(
    request: IIntegrationChainRequest,
    configBranch: string,
    files: readonly IConflictedFile[],
  ): IDiagnostic {
    const paths = files.map(({ path }) => path).join(', ');
    return {
      code: 'Repo/ResolutionReplayed',
      severity: DiagnosticSeverity.note,
      message:
        `The generated change conflicts with custom code on '${request.integratedBranch}' in ` +
        `${paths}, as it did on '${integratedBranchPrefix}${configBranch}', where the conflict ` +
        'was resolved. That resolution was used, so no conflict review opens.',
      location: { spec: null, config: null, surface: null },
      target: request.target,
      fix: null,
    };
  }
}
