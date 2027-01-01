import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  generatedConflictBranch,
  integratedConflictBranch,
  nextBranch,
} from '../constants/conflict-review.constant.js';
import { generatedBranch, productionRemote } from '../constants/generated-commit.constant.js';
import { ConflictReviewNotResumableException } from '../exceptions/conflict-review-not-resumable.exception.js';
import { IntegrateRepoInvalidException } from '../exceptions/integrate-repo-invalid.exception.js';
import type { IConflictReviewState } from '../interfaces/i-conflict-review-state.js';
import type { IIntegrationBaseline } from '../interfaces/i-integration-baseline.js';
import type { IIntegrationChainParts } from '../interfaces/i-integration-chain-parts.js';
import type { IIntegrationChainRequest } from '../interfaces/i-integration-chain-request.js';
import type { IIntegrationConflict } from '../interfaces/i-integration-conflict.js';
import type { IProductionCloneRequest } from '../interfaces/i-production-clone-request.js';
import type { IQueuePickOutcome } from '../interfaces/i-queue-pick-outcome.js';
import type { IQueuePickVetting } from '../interfaces/i-queue-pick-vetting.js';
import type { ConfigBranchResolutionService } from './config-branch-resolution.service.js';

/**
 * Carries a clone's queued generated commits onto its integrated branch after `build --integrate`
 * commits onto `generated` (F37 merge chain; M6 design §3.2.3–4, §3.2.6): pause, resume, cherry-pick
 * the queue in order, check the custom-code invariant, open a conflict review, push.
 *
 * @remarks
 * Read from the repository alone, so no CI memory is needed:
 * - an unmerged conflict review pauses integration: the build reaches `generated` only and raises
 *   `Repo/IntegrationPaused` (under `--resume`, it fails instead);
 * - a merged one resumes: the integrated branch fast-forwards to it, and once the invariant holds
 *   a `--push` run deletes both conflict branches, on `origin` and then here (ON-45);
 * - the queue is then cherry-picked in order. The AST merge settles a pick's unmerged files, all or
 *   none (tasks 560–563); the first conflict it does not settle stops the queue and opens a review.
 *   Each merged pick is type-checked before it lands (570-V); one that breaks custom code stops
 *   the queue and opens a review the same way;
 * - the invariant compares the custom code before and after the whole run. On a Fatal both local
 *   branches are reset, no review is opened, and nothing is pushed.
 *
 * Stainlex-own, UNCONFIRMED against Stainless: the integrated branch is `next` when the clone or
 * `origin` has one, else the release branch the caller resolved (F38's order); a review
 * still open under `--resume` fails the run.
 */
export class IntegrationChainService {
  /**
   * @param parts - git, the branches, the merge chain, the invariant and the conflict review.
   * @param conflictResolution - the AST merge that settles a pick's unmerged files.
   */
  constructor(
    private readonly parts: IIntegrationChainParts,
    private readonly conflictResolution: ConfigBranchResolutionService,
  ) {}

  /**
   * Finds the clone's integrated branch before anything is built, creating the local branch from
   * `origin`'s copy when only that exists.
   *
   * @param clone - the target, its clone and its `production_repo`.
   * @param releaseBranch - the target's release branch, as the caller resolved it from the config
   *   (F38: `publish.release.branch`, then `production_repo`'s `#branch`, then `main`).
   * @returns the integrated branch's name: `next`, else the release branch. When neither exists
   *   (a new SDK), the release branch's name, and `integrate` starts it (ON-42).
   * @throws IntegrateRepoInvalidException when that branch is checked out, even unborn: moving or
   *   creating it would desync that checkout (P5). The message says to detach first.
   * @throws GitCommandFailedException when git cannot run.
   */
  async prepareIntegratedBranch(
    clone: IProductionCloneRequest,
    releaseBranch: string,
  ): Promise<string> {
    const { outputPath } = clone;
    const branches = this.parts.generatedBranchService;
    let integratedBranch = releaseBranch;
    for (const branch of [nextBranch, releaseBranch]) {
      if (await branches.ensureLocalBranch(outputPath, branch, productionRemote)) {
        integratedBranch = branch;
        break;
      }
    }
    if (await branches.isBranchCheckedOut(outputPath, integratedBranch)) {
      throw new IntegrateRepoInvalidException(
        clone.target,
        outputPath,
        `its integrated branch '${integratedBranch}' is checked out, and integrating onto it would ` +
          "desync that checkout; detach first ('git switch --detach', or in a clone with no " +
          "commits yet 'git switch --orphan <another-branch>')",
      );
    }
    return integratedBranch;
  }

  /**
   * Runs the merge chain for one clone, after its build was committed onto `generated`.
   *
   * @param request - the clone, its target and integrated branch, what was committed, and the flags.
   * @param collector - receives `Repo/IntegrationPaused`, `Repo/SemanticMergeApplied`,
   *   `Repo/ConflictPrOpened`, `Repo/ConflictPrCloseDeferred`, `Repo/CustomCodeChanged`, and the
   *   post-merge vetting's `Repo/MergeVetFailed` and `Repo/MergeVetInconclusive`.
   * @returns `true` after starting a missing integrated branch at the `generated` tip (ON-42);
   *   `false` when the custom-code invariant failed (`Repo/CustomCodeChanged` raised, both
   *   branches reset, nothing pushed), else `true`: the branches are integrated and, under
   *   `--push`, pushed, or the build was paused on `generated`.
   * @throws ConflictReviewNotResumableException under `--resume` with the review unmerged, when
   *   the integrated branch cannot fast-forward to the merged review, or when a new conflict needs
   *   a review while the earlier one still waits for a `--push` run to close it.
   * @throws CustomCommitAfterResolutionException when the integrated branch holds commits after an
   *   unchecked resolution that stainlex did not pick (ON-45).
   * @throws RemoteBranchRewoundException under `--push` when `origin` force-pushed a review branch.
   * @throws IntegrationBaseNotFoundException when the integrated and generated branches share no
   *   history (ON-37).
   * @throws PushRejectedException when the remote rejects every push attempt.
   * @throws GitCommandFailedException when git cannot run, or a branch is checked out or moved.
   */
  async integrate(
    request: IIntegrationChainRequest,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    if (await this.startMissingIntegratedBranch(request, collector)) {
      return true;
    }
    const review = await this.readReview(request);
    const run = this.parts.mergeChain.vetting.createRun(request, collector, true);
    const isChecked = await this.parts.conflictReview.closing.isResolutionChecked(request, review);
    if (
      review !== null &&
      !(await this.parts.mergeChain.vetting.isReviewReady(run, request, review, isChecked))
    ) {
      return this.pause(request, review, review.mergedTip !== null, collector).then(() => true);
    }
    const before = await this.captureStateAndResume(request, review, review?.mergedTip ?? null);
    const picked = await this.pickQueue(request, before, run);
    const resolvedPaths = [...new Set([...before.resolvedPaths, ...picked.resolvedPaths])].sort();
    const baseline = { ...before, resolvedPaths };
    if (!(await this.checkCustomCode(request, baseline, picked.newGenerated, collector))) {
      return false;
    }
    await this.publish(request, review, picked.conflict, collector);
    return true;
  }

  /**
   * Starts the integrated branch of a new SDK, when it does not exist, at the `generated` tip and
   * integrates nothing: there is no custom code yet to carry (ON-42). Pushes both branches under
   * `--push`.
   *
   * @param request - the clone, its target, its integrated branch and the flags.
   * @param collector - receives `Repo/IntegratedBranchStarted`.
   * @returns whether the branch was missing and has been started; `false` leaves it alone.
   * @throws GitCommandFailedException when the branch appeared meanwhile or is checked out.
   */
  private async startMissingIntegratedBranch(
    request: IIntegrationChainRequest,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { repositoryPath, integratedBranch } = request;
    const integratedRef = `refs/heads/${integratedBranch}`;
    if ((await this.parts.branches.findTip(repositoryPath, integratedRef)) !== null) {
      return false;
    }
    const generatedRef = `refs/heads/${generatedBranch}`;
    const generatedTip = await this.parts.git.resolveRevision(repositoryPath, generatedRef);
    await this.parts.branches.updateBranches(repositoryPath, [
      { branch: integratedBranch, expectedTip: null, target: generatedTip },
    ]);
    collector.add({
      code: 'Repo/IntegratedBranchStarted',
      severity: DiagnosticSeverity.note,
      message:
        `'${integratedBranch}' did not exist, so it starts at the '${generatedBranch}' commit ` +
        `${generatedTip}; there is no custom code to integrate yet.`,
      location: { spec: null, config: null, surface: null },
      target: request.target,
      fix: null,
    });
    if (request.isPushing) {
      await this.parts.git.pushFastForward(repositoryPath, productionRemote, [
        generatedBranch,
        integratedBranch,
      ]);
    }
    return true;
  }

  /**
   * Reads the conflict review, after bringing its remote-tracking refs up to `origin` under
   * `--push` (ON-44: a moved remote review is never skipped silently).
   *
   * @param request - the clone and the flags.
   * @returns the review, or `null` when there is none.
   */
  private async readReview(
    request: IIntegrationChainRequest,
  ): Promise<IConflictReviewState | null> {
    const { conflictReview } = this.parts;
    if (request.isPushing) {
      await conflictReview.syncRemote(request.repositoryPath);
    }
    return conflictReview.readState(request.repositoryPath);
  }

  /**
   * Leaves the build on `generated` while the review is open. Under `--push` it pushes `generated`
   * and the review branches that exist only locally, so the forge has the review to merge (F37
   * merge chain, step 4); all fast-forward only. It never pushes the integrated branch: while a
   * review is open, only the close does, after the invariant passed (ON-52).
   *
   * @param request - the clone and the flags.
   * @param review - the open review, with where its branches exist.
   * @param isResolutionHeld - whether the review is merged but its resolution failed post-merge
   *   vetting (`Repo/MergeVetFailed` already raised), so it stays open rather than being unmerged.
   * @param collector - receives `Repo/IntegrationPaused` (for an unmerged review) and
   *   `Repo/IntegratedBranchHeldBack`.
   * @throws ConflictReviewNotResumableException under `--resume`.
   */
  private async pause(
    request: IIntegrationChainRequest,
    review: IConflictReviewState,
    isResolutionHeld: boolean,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const reviewName = `the review from '${generatedConflictBranch}' into '${integratedConflictBranch}'`;
    if (request.isResuming) {
      throw new ConflictReviewNotResumableException(
        request.repositoryPath,
        isResolutionHeld
          ? `${reviewName} is merged, but its result still fails the type check`
          : `${reviewName} is not merged yet`,
      );
    }
    if (!isResolutionHeld) {
      this.parts.conflictReview.reportPaused(request, collector);
    }
    if (request.isPushing) {
      const { repositoryPath } = request;
      const unpublished = await this.parts.conflictReview.listUnpublishedBranches(
        repositoryPath,
        review,
      );
      await this.parts.git.pushFastForward(repositoryPath, productionRemote, [
        generatedBranch,
        ...unpublished,
      ]);
      await this.parts.conflictReview.reportHeldBack(request, collector);
    }
  }

  /**
   * Records what the integrated branch carried before this run, then resumes from a merged review.
   *
   * @param request - the clone and its integrated branch.
   * @param review - the conflict review, or `null` when there is none.
   * @param mergedTip - the merged review's tip, or `null` when there is nothing to resume.
   * @returns the custom-code baseline. With no review to resume, or one whose resolution an earlier
   *   run already checked (ON-45): the integrated tip, the generated commit it carries, and no
   *   resolved paths. When the resolution is still unchecked: the integrated tip recorded just
   *   before the fast-forward (ON-44), the generated commit it carries (the opening merge's second
   *   parent: no generated commit lands while a review is open), and the paths the opening merge
   *   lists, so the human's resolution is always checked and a Fatal resets no further back than
   *   the recorded tip.
   */
  private async captureStateAndResume(
    request: IIntegrationChainRequest,
    review: IConflictReviewState | null,
    mergedTip: string | null,
  ): Promise<IIntegrationBaseline> {
    const { repositoryPath, integratedBranch } = request;
    const { git, conflictReview } = this.parts;
    if (review !== null && mergedTip !== null) {
      await this.assertReviewNotCheckedOut(repositoryPath, review);
      const previousIntegrated = await conflictReview.closing.resume(request, review, mergedTip);
      if (previousIntegrated !== null) {
        return {
          previousIntegrated,
          previousGenerated: await git.resolveRevision(repositoryPath, `${review.openingMerge}^2`),
          resolvedPaths: review.conflictingPaths,
          isClosingReview: true,
          isAcceptingCustomOnlyHunks: review.isMergeVetReview,
        };
      }
    }
    return {
      previousIntegrated: await git.resolveRevision(
        repositoryPath,
        `refs/heads/${integratedBranch}`,
      ),
      previousGenerated: await this.parts.mergeChain.findQueueBase(
        repositoryPath,
        integratedBranch,
        generatedBranch,
      ),
      resolvedPaths: [],
      isClosingReview: false,
      isAcceptingCustomOnlyHunks: false,
    };
  }

  /**
   * Refuses to resume while a conflict branch is checked out, before anything moves: the resume
   * deletes both, which would leave that checkout on a deleted branch.
   *
   * @param repositoryPath - the clone's working directory.
   * @param review - the merged review, with its local branches.
   * @throws ConflictReviewNotResumableException when one is checked out.
   */
  private async assertReviewNotCheckedOut(
    repositoryPath: string,
    review: IConflictReviewState,
  ): Promise<void> {
    for (const { branch } of review.localBranches) {
      if (await this.parts.generatedBranchService.isBranchCheckedOut(repositoryPath, branch)) {
        throw new ConflictReviewNotResumableException(
          repositoryPath,
          `'${branch}' is checked out; switch away from it (for example 'git switch --detach') first`,
        );
      }
    }
  }

  /**
   * Cherry-picks the queue onto the integrated branch in order, letting the AST merge settle each
   * conflict, vetting each merged pick with the target's type check before it lands (570-V), and
   * stopping at the first conflict it does not settle or pick that fails the check.
   *
   * @param request - the clone, its target, its integrated branch and its type check.
   * @param before - the run's baseline: whether the picks land on a resolution that is not checked
   *   yet, so each is recorded for a rerun to recognise as the build's own (ON-48), and the tip
   *   before the run, which the integrated branch is set back to when a pick throws (570-V fix
   *   round 1), before the error is rethrown.
   * @param vetting - the run's vetting, whose collector also receives `Repo/SemanticMergeApplied`
   *   for each file the AST merge settled, once its pick has landed.
   * @returns the generated commit the integrated branch carries afterwards, the conflict that
   *   stopped the queue (or `null` when every commit landed), and the paths the AST merge settled.
   */
  private pickQueue(
    request: IIntegrationChainRequest,
    before: IIntegrationBaseline,
    vetting: IQueuePickVetting,
  ): Promise<IQueuePickOutcome> {
    const { repositoryPath, integratedBranch } = request;
    const { collector } = vetting;
    const { mergeChain, conflictReview } = this.parts;
    const recordPick = (integratedCommit: string): Promise<void> =>
      conflictReview.closing.recordPick(repositoryPath, integratedCommit);
    const picking = mergeChain.pickQueue(repositoryPath, integratedBranch, generatedBranch, {
      onPicked: before.isClosingReview ? recordPick : null,
      resolution: {
        resolver: this.conflictResolution.createResolver(request, collector),
        collector,
      },
      vetting,
    });
    return picking.catch(async (error: unknown) => {
      await mergeChain.restoreTip(repositoryPath, integratedBranch, before.previousIntegrated);
      throw error;
    });
  }

  /**
   * Runs the custom-code invariant over the whole run: always when a merged review is being
   * resumed or closed, so a review is never closed unchecked; otherwise when the integrated branch
   * moved.
   *
   * @param request - the clone and what this build committed.
   * @param before - the generated commit and tip the integrated branch had, and the paths a human
   *   or the AST merge resolved.
   * @param newGenerated - the generated commit the integrated branch carries now.
   * @param collector - receives `Repo/CustomCodeChanged`.
   * @returns whether the custom code held; when not, both branches were reset.
   */
  private async checkCustomCode(
    request: IIntegrationChainRequest,
    before: IIntegrationBaseline,
    newGenerated: string,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { repositoryPath, integratedBranch, committedGenerated } = request;
    const { git, branches } = this.parts;
    const integratedTip = await git.resolveRevision(
      repositoryPath,
      `refs/heads/${integratedBranch}`,
    );
    if (!before.isClosingReview && integratedTip === before.previousIntegrated) {
      return true;
    }
    const generatedTip = await git.resolveRevision(repositoryPath, `refs/heads/${generatedBranch}`);
    const generatedBefore =
      committedGenerated === null
        ? null
        : await branches.findTip(repositoryPath, `${committedGenerated}^`);
    const outcome = await this.parts.invariant.check(
      {
        ...before,
        repositoryPath,
        generatedBranch,
        integratedBranch,
        newGenerated,
        generatedResetTarget: generatedBefore ?? generatedTip,
        // The configured `extra-files` join here with the release-please config (task 572).
        releaseManagedPaths: [],
      },
      collector,
    );
    return outcome.isHeld;
  }

  /**
   * Records that the review this run resumed from is checked (the invariant held), pushes under
   * `--push`, closes that review, and opens a new one for a conflict: the branches that moved
   * first, then the old review's deletion on `origin` and here, then the new review's branches, so
   * a failed push never leaves `origin` without both the review and its resolution, and the clone
   * never forgets a review `origin` still holds (ON-45).
   *
   * @param request - the clone, its target and the flags.
   * @param review - the merged review, checked by this run or an earlier one, or `null`.
   * @param conflict - the conflict that stopped the queue, or `null`.
   * @param collector - receives `Repo/ConflictPrCloseDeferred` and `Repo/ConflictPrOpened`.
   * @throws ConflictReviewNotResumableException when a new conflict needs a review while the
   *   earlier one still waits for a `--push` run to close it.
   */
  private async publish(
    request: IIntegrationChainRequest,
    review: IConflictReviewState | null,
    conflict: IIntegrationConflict | null,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const { repositoryPath, integratedBranch, isPushing } = request;
    const { git, conflictReview } = this.parts;
    const mergedTip = review?.mergedTip ?? null;
    if (mergedTip !== null) {
      await conflictReview.closing.markChecked(repositoryPath, mergedTip);
    }
    if (isPushing) {
      await git.pushFastForward(repositoryPath, productionRemote, [
        generatedBranch,
        integratedBranch,
      ]);
    }
    const isReviewKept =
      review !== null && !(await conflictReview.closing.close(request, review, collector));
    if (conflict === null) {
      return;
    }
    if (isReviewKept) {
      throw new ConflictReviewNotResumableException(
        repositoryPath,
        `generated commit ${conflict.conflictingCommit} conflicts with custom code and needs a ` +
          "review, but the earlier review's branches are kept until a '--push' run closes it; " +
          "run 'stainlex build --integrate --push'",
      );
    }
    await this.openReview(request, conflict, collector);
  }

  /**
   * Opens the review of a conflict: creates its two branches, pushes them under `--push` so the
   * forge has them, and opens the request.
   *
   * @param request - the clone, its target and the flags.
   * @param conflict - the conflict that stopped the queue.
   * @param collector - receives `Repo/ConflictPrOpened`.
   */
  private async openReview(
    request: IIntegrationChainRequest,
    conflict: IIntegrationConflict,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const { repositoryPath, integratedBranch } = request;
    const { git, conflictReview } = this.parts;
    await conflictReview.open(repositoryPath, integratedBranch, conflict);
    if (request.isPushing) {
      await git.pushFastForward(repositoryPath, productionRemote, [
        integratedConflictBranch,
        generatedConflictBranch,
      ]);
    }
    await conflictReview.requestReview(request, conflict, collector);
  }
}
