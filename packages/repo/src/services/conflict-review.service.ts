import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  conflictingPathTrailerKey,
  conflictMergeText,
  generatedConflictBranch,
  integratedConflictBranch,
  mergeVetReviewReason,
  reviewReasonTrailerKey,
} from '../constants/conflict-review.constant.js';
import {
  generatedBranch,
  generatedCommitTrailerKey,
  productionRemote,
} from '../constants/generated-commit.constant.js';
import { ConflictReviewMismatchReason } from '../enums/conflict-review-mismatch-reason.enum.js';
import { ConflictReviewMismatchException } from '../exceptions/conflict-review-mismatch.exception.js';
import { ConflictReviewNotResumableException } from '../exceptions/conflict-review-not-resumable.exception.js';
import type { IBranchTip } from '../interfaces/i-branch-tip.js';
import type { IConflictReviewState } from '../interfaces/i-conflict-review-state.js';
import type { IIntegrationChainRequest } from '../interfaces/i-integration-chain-request.js';
import type { IIntegrationConflict } from '../interfaces/i-integration-conflict.js';
import type { IReviewRequestHost } from '../ports/review-request-host.port.js';
import { ConflictReviewCloseService } from './conflict-review-close.service.js';
import { ConflictReviewTextService } from './conflict-review-text.service.js';
import type { GitBranchService } from './git-branch.service.js';
import type { GitRepositoryService } from './git-repository.service.js';

/** The conflict branches, in the order they are read, created and deleted. */
const conflictBranches: readonly string[] = [integratedConflictBranch, generatedConflictBranch];

/**
 * The conflict review (F37 merge chain, step 4; M6 design §3.2.3.3–4): when a generated commit's
 * cherry-pick leaves files unmerged, two branches and a review request from one into the other, and
 * later the resume.
 *
 * @remarks
 * Stainless's exact pull-request shape is UNCONFIRMED, so this one is stainlex's own:
 * - `integrated--merge-conflict` is the integrated tip with the previous generated commit merged in
 *   by `-s ours` (first parent: the integrated tip), so the review's merge base is that commit and
 *   the forge shows exactly the cherry-pick's conflict. The merge carries
 *   `Stainlex-Generated-Commit: <conflicting commit>`, so once the integrated branch fast-forwards to
 *   the merged review, the trailer queue resumes after it and never picks that commit again; and one
 *   `Stainlex-Conflicting-Path` per unmerged path, so a resume knows what the human resolved.
 * - `generated--merge-conflict` is the conflicting generated commit; the review goes from it into
 *   the first.
 * - Everything is read from the repository alone: a local branch, else `origin`'s remote-tracking
 *   one. The review counts as merged once its base branch contains the conflicting commit, so it
 *   must be merged with a merge commit; a squash or a rebase keeps integration paused.
 * - Branches are created only where none exists and deleted only from the tip read, on the remote
 *   with a leased `push --delete` and then locally in one ref transaction: deleted and recreated,
 *   never overwritten. Resuming from a merged review and closing it are {@link closing}'s.
 */
export class ConflictReviewService {
  /** Resumes from a merged review, records that it was checked, and closes it (ON-44, ON-45). */
  readonly closing: ConflictReviewCloseService;

  /** Words the review request and the resume step. */
  private readonly text = new ConflictReviewTextService();

  /**
   * @param git - reads revisions and trailers.
   * @param branches - reads tips and ancestry, makes the merge, and moves and deletes branches.
   * @param host - holds the review request: a forge, or the local host.
   */
  constructor(
    private readonly git: GitRepositoryService,
    private readonly branches: GitBranchService,
    private readonly host: IReviewRequestHost,
  ) {
    this.closing = new ConflictReviewCloseService(git, branches);
  }

  /**
   * Reads the conflict review the repository holds, if any.
   *
   * @param repositoryPath - the clone's working directory.
   * @returns the review's opening merge, the conflicting commit and paths, its merged tip (`null`
   *   while unmerged), and where its branches exist; or `null` when there is no review. The review
   *   is identified by its opening merge (ON-44): the local and remote-tracking base branches are
   *   used together only when both lead back to the same one, and then the newer tip, the one
   *   that contains the other, is the review's (ON-48). It counts as merged once that tip contains
   *   the conflicting commit and every tip of `generated--merge-conflict`, so commits pushed onto
   *   the review's head after it merged keep it open.
   * @throws ConflictReviewMismatchException when the local and remote base branches lead back to
   *   different opening merges, or to the same one with tips that have diverged.
   * @throws ConflictReviewNotResumableException when a branch named `integrated--merge-conflict`
   *   holds no merge that stainlex made, so it is not a conflict review.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readState(repositoryPath: string): Promise<IConflictReviewState | null> {
    const localBranches = await this.findTips(repositoryPath, 'refs/heads');
    const remoteBranches = await this.findTips(repositoryPath, `refs/remotes/${productionRemote}`);
    const reviewTips = [...localBranches, ...remoteBranches]
      .filter(({ branch }) => branch === integratedConflictBranch)
      .map(({ tip }) => tip);
    const openingMerges = await Promise.all(
      reviewTips.map((tip) => this.readOpeningMerge(repositoryPath, tip)),
    );
    const [openingMerge, otherOpeningMerge] = openingMerges;
    if (openingMerge === undefined) {
      return null;
    }
    if (otherOpeningMerge !== undefined && otherOpeningMerge !== openingMerge) {
      throw new ConflictReviewMismatchException(
        repositoryPath,
        openingMerge,
        otherOpeningMerge,
        ConflictReviewMismatchReason.differentReviews,
      );
    }
    const trailers = await this.git.history.readTrailers(repositoryPath, openingMerge);
    const valuesOf = (key: string): string[] =>
      trailers.filter((trailer) => trailer.key === key).map(({ value }) => value);
    const [conflictingCommit = ''] = valuesOf(generatedCommitTrailerKey);
    const reviewHeads = [...localBranches, ...remoteBranches]
      .filter(({ branch }) => branch === generatedConflictBranch)
      .map(({ tip }) => tip);
    return {
      openingMerge,
      conflictingCommit,
      conflictingPaths: valuesOf(conflictingPathTrailerKey),
      isMergeVetReview: valuesOf(reviewReasonTrailerKey).includes(mergeVetReviewReason),
      mergedTip: await this.findMergedTip(
        repositoryPath,
        await this.requireNewestTip(repositoryPath, reviewTips),
        [conflictingCommit, ...reviewHeads],
      ),
      localBranches,
      remoteBranches,
    };
  }

  /**
   * Brings the review branches' remote-tracking refs up to `origin`'s own tips, before they are
   * read under `--push` (ON-44): a review branch `origin` has moved is fetched, fast-forward only,
   * so a newer resolution is used and a different review is refused by {@link readState}; one
   * `origin` no longer has loses its stale tracking ref.
   *
   * @param repositoryPath - the clone's working directory.
   * @returns once the tracking refs match `origin`.
   * @throws RemoteBranchRewoundException when `origin` rewound a review branch (a force-push).
   * @throws GitCommandFailedException when git cannot run.
   */
  async syncRemote(repositoryPath: string): Promise<void> {
    const tracked = await this.findTips(repositoryPath, `refs/remotes/${productionRemote}`);
    if (tracked.length > 0) {
      await this.branches.syncRemoteTrackingBranches(repositoryPath, productionRemote, tracked);
    }
  }

  /**
   * Lists the review branches that exist locally with commits `origin` lacks: no remote-tracking
   * ref, or one the local tip descends from (compared by commit, not by name).
   *
   * @param repositoryPath - the clone's working directory.
   * @param state - the review, with its local and remote tips.
   * @returns the branch names to push, fast-forward only.
   */
  async listUnpublishedBranches(
    repositoryPath: string,
    state: IConflictReviewState,
  ): Promise<string[]> {
    const unpublished: string[] = [];
    for (const { branch, tip } of state.localBranches) {
      const remote = state.remoteBranches.find((candidate) => candidate.branch === branch);
      const isAhead =
        remote === undefined ||
        (remote.tip !== tip && (await this.branches.isAncestor(repositoryPath, remote.tip, tip)));
      if (isAhead) {
        unpublished.push(branch);
      }
    }
    return unpublished;
  }

  /**
   * Creates the two conflict branches for a generated commit whose cherry-pick conflicted. No
   * request is opened yet: a forge needs the branches pushed first.
   *
   * @param repositoryPath - the clone's working directory.
   * @param integratedBranch - the integrated branch, by name; it does not move.
   * @param conflict - the previous and the conflicting generated commit, and the unmerged paths.
   * @returns once both branches exist.
   * @throws GitCommandFailedException when either branch already exists (nothing is replaced), or
   *   git cannot run.
   */
  async open(
    repositoryPath: string,
    integratedBranch: string,
    conflict: IIntegrationConflict,
  ): Promise<void> {
    const integratedTip = await this.git.resolveRevision(
      repositoryPath,
      `refs/heads/${integratedBranch}`,
    );
    const merge = await this.branches.commitMerge(
      repositoryPath,
      integratedTip,
      conflict.previousGenerated,
      {
        text: conflictMergeText,
        trailers: [
          { key: generatedCommitTrailerKey, value: conflict.conflictingCommit },
          ...conflict.conflictingPaths.map((path) => ({
            key: conflictingPathTrailerKey,
            value: path,
          })),
          ...(conflict.isMergeVetFailure
            ? [{ key: reviewReasonTrailerKey, value: mergeVetReviewReason }]
            : []),
        ],
      },
    );
    await this.branches.updateBranches(repositoryPath, [
      { branch: integratedConflictBranch, expectedTip: null, target: merge },
      { branch: generatedConflictBranch, expectedTip: null, target: conflict.conflictingCommit },
    ]);
  }

  /**
   * Opens the review request for the conflict branches (or finds the one already open) and raises
   * `Repo/ConflictPrOpened`.
   *
   * @param chain - the target and its integrated branch; nothing else of the chain is read.
   * @param conflict - the conflicting commit and the unmerged paths.
   * @param collector - receives the Warning, naming the files and the local route.
   * @param details - the caller's own Markdown sections, written after the local route.
   * @returns once the request is open.
   */
  async requestReview(
    chain: Pick<IIntegrationChainRequest, 'target' | 'integratedBranch'>,
    conflict: IIntegrationConflict,
    collector: DiagnosticCollector,
    details: readonly string[] = [],
  ): Promise<void> {
    const request =
      (await this.host.findReviewRequest(generatedConflictBranch, integratedConflictBranch)) ??
      (await this.host.openReviewRequest({
        head: generatedConflictBranch,
        base: integratedConflictBranch,
        title: this.text.describeTitle(conflict),
        body: [this.text.describeLocalRoute(chain.integratedBranch, conflict), ...details].join(
          '\n\n',
        ),
      }));
    const where = request.url === null ? '' : ` at ${request.url}`;
    const relation = conflict.isMergeVetFailure
      ? 'merges cleanly but breaks the type check of custom code'
      : 'conflicts with custom code';
    collector.add({
      code: 'Repo/ConflictPrOpened',
      severity: DiagnosticSeverity.warning,
      message:
        `Generated commit ${conflict.conflictingCommit} ${relation} on ` +
        `'${chain.integratedBranch}' in ${conflict.conflictingPaths.join(', ')}; a review from ` +
        `'${generatedConflictBranch}' into '${integratedConflictBranch}' is open${where}, and ` +
        'integration is paused until it merges.',
      location: { spec: null, config: null, surface: null },
      target: chain.target,
      fix: this.text.describeResumeStep(),
    });
  }

  /**
   * Raises `Repo/IntegrationPaused` for a build that reached `generated` only.
   *
   * @param chain - the clone and its target.
   * @param collector - receives the Note.
   */
  reportPaused(chain: IIntegrationChainRequest, collector: DiagnosticCollector): void {
    collector.add({
      code: 'Repo/IntegrationPaused',
      severity: DiagnosticSeverity.note,
      message:
        `The conflict review from '${generatedConflictBranch}' into '${integratedConflictBranch}' ` +
        `is not merged, so this build reached '${generatedBranch}' only and waits in the queue.`,
      location: { spec: null, config: null, surface: null },
      target: chain.target,
      fix: this.text.describeResumeStep(),
    });
  }

  /**
   * Raises `Repo/IntegratedBranchHeldBack` when a paused `--push` run leaves commits of the
   * integrated branch unpushed: while a review is open, only the build that closes it pushes the
   * integrated branch, after the custom-code check passed in that run (ON-51, ON-52).
   *
   * @param chain - the clone, its target and its integrated branch.
   * @param collector - receives the Note, when the local tip is not the one `origin`'s
   *   remote-tracking ref shows.
   */
  async reportHeldBack(
    chain: IIntegrationChainRequest,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const { repositoryPath, integratedBranch } = chain;
    const [tip, remoteTip] = await Promise.all(
      [
        `refs/heads/${integratedBranch}`,
        `refs/remotes/${productionRemote}/${integratedBranch}`,
      ].map((ref) => this.branches.findTip(repositoryPath, ref)),
    );
    if (tip === remoteTip) {
      return;
    }
    collector.add({
      code: 'Repo/IntegratedBranchHeldBack',
      severity: DiagnosticSeverity.note,
      message:
        `'${integratedBranch}' holds commits '${productionRemote}' lacks, and this build did not ` +
        'push them: while the conflict review is open, the integrated branch is pushed only by ' +
        'the build that closes the review, after its custom-code check passes.',
      location: { spec: null, config: null, surface: null },
      target: chain.target,
      fix: this.text.describeResumeStep(),
    });
  }

  /**
   * Finds each conflict branch under a ref prefix.
   *
   * @param repositoryPath - the clone's working directory.
   * @param prefix - `refs/heads` or `refs/remotes/origin`.
   * @returns the branches that exist there, with their tips, in {@link conflictBranches} order.
   */
  private async findTips(repositoryPath: string, prefix: string): Promise<IBranchTip[]> {
    const tips = await Promise.all(
      conflictBranches.map((branch) =>
        this.branches.findTip(repositoryPath, `${prefix}/${branch}`),
      ),
    );
    return conflictBranches.flatMap((branch, index) => {
      const tip = tips[index] ?? null;
      return tip === null ? [] : [{ branch, tip }];
    });
  }

  /**
   * Picks the newest of the review base tips: the one that contains the other (ON-48).
   *
   * @param repositoryPath - the clone's working directory.
   * @param reviewTips - the local and the remote-tracking `integrated--merge-conflict` tips, which
   *   lead back to one opening merge.
   * @returns the tip every other tip is an ancestor of, so using it and deleting the others loses
   *   no commit.
   * @throws ConflictReviewMismatchException when the tips have diverged, naming both.
   */
  private async requireNewestTip(
    repositoryPath: string,
    reviewTips: readonly string[],
  ): Promise<string> {
    const [tip = '', otherTip = tip] = reviewTips;
    if (await this.branches.isAncestor(repositoryPath, otherTip, tip)) {
      return tip;
    }
    if (await this.branches.isAncestor(repositoryPath, tip, otherTip)) {
      return otherTip;
    }
    throw new ConflictReviewMismatchException(
      repositoryPath,
      tip,
      otherTip,
      ConflictReviewMismatchReason.divergedTips,
    );
  }

  /**
   * Tells whether the review's newest base tip contains every commit the review must have merged.
   *
   * @param repositoryPath - the clone's working directory.
   * @param reviewTip - the newest `integrated--merge-conflict` tip.
   * @param required - the conflicting commit and the review head's tips.
   * @returns that tip, or `null` while the review is unmerged.
   */
  private async findMergedTip(
    repositoryPath: string,
    reviewTip: string,
    required: readonly string[],
  ): Promise<string | null> {
    const contained = await Promise.all(
      required.map((commit) => this.branches.isAncestor(repositoryPath, commit, reviewTip)),
    );
    return contained.every(Boolean) ? reviewTip : null;
  }

  /**
   * Reads the opening merge a review base tip leads back to.
   *
   * @param repositoryPath - the clone's working directory.
   * @param tip - a local or remote-tracking `integrated--merge-conflict` tip.
   * @returns the newest commit on its first-parent chain that carries `Stainlex-Generated-Commit`.
   * @throws ConflictReviewNotResumableException when there is none: the branch is not a review.
   */
  private async readOpeningMerge(repositoryPath: string, tip: string): Promise<string> {
    const openingMerge = await this.git.history.findNewestTrailerCommit(
      repositoryPath,
      tip,
      generatedCommitTrailerKey,
    );
    if (openingMerge === null) {
      throw new ConflictReviewNotResumableException(
        repositoryPath,
        `a branch named '${integratedConflictBranch}' exists but holds no merge that stainlex ` +
          'made, so it is not a conflict review; rename or delete that branch',
      );
    }
    return openingMerge;
  }
}
