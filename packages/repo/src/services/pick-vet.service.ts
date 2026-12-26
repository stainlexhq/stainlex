import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import { integratedConflictBranch } from '../constants/conflict-review.constant.js';
import { mergeVetFailureReasons } from '../constants/merge-vet-failure-reason.constant.js';
import { MergeVetFailureReason } from '../enums/merge-vet-failure-reason.enum.js';
import { MergeVetVerdict } from '../enums/merge-vet-verdict.enum.js';
import type { IConflictReviewState } from '../interfaces/i-conflict-review-state.js';
import type { IIntegratedTreeCheckOutcome } from '../interfaces/i-integrated-tree-check-outcome.js';
import type { IIntegrationChainRequest } from '../interfaces/i-integration-chain-request.js';
import type { IMergeVetFailure } from '../interfaces/i-merge-vet-failure.js';
import type { IMergeVetJudgement } from '../interfaces/i-merge-vet-judgement.js';
import type { IPickVetLog } from '../interfaces/i-pick-vet-log.js';
import type { IPickVetScope } from '../interfaces/i-pick-vet-scope.js';
import type { IQueuePickVetting } from '../interfaces/i-queue-pick-vetting.js';
import type { IVettedTree } from '../interfaces/i-vetted-tree.js';
import type { GitRepositoryService } from './git-repository.service.js';
import type { MergeVetComparisonService } from './merge-vet-comparison.service.js';

/**
 * Post-merge vetting's judgement (F37, M6b task 570-V; controller ruling of 2026-11-21): whether a
 * merged tree that fails the target's type check failed because of the merge.
 *
 * @remarks
 * Each tree is written outside the user's checkout and removed afterwards. Only a failing merged
 * tree costs more checks: the tree before it (the pick's first parent, or a review's base) and, when
 * that passes or is empty, the generated commit's own tree.
 *
 * When the tree before it fails too (G2, controller ruling of 2026-12-05; stainlex's own rule), the
 * error sets are compared, not the exit codes: an error the merged tree prints and the tree before
 * does not is merge-induced (`failed`), a repeat of one the parent prints included (multiset); errors
 * in both were there before (`alreadyFailing`). A merged tree whose output holds no error line is
 * `failed` too, never the parent's failure; with only unresolved-module errors, the flagged files
 * are compared instead.
 * Unresolved-module errors (an SDK whose dependencies the machine lacks) are left out of that
 * comparison and raised once per run as `Repo/MergeVetEnvironment`. So is a new error that follows
 * from an unresolved third-party import in its own file, of an unknown or untyped kind, where the
 * checker's unresolved imports cascade (Python; G2 round 2, fix round 1).
 * A CLI is checked against the Go SDK this run integrated, so the tree before it may fail only for that SDK's
 * changes: it is no baseline, and the merge is judged as if it passed (M10 task 835). A CLI whose custom code was
 * broken before is reported again rather than passed over.
 * When the tree before it passes or is empty, in order:
 * 1. the generated tree passes: the merge broke the build (`failed`);
 * 2. a file the merged check flags that the generated tree lacks (custom code): the merge broke
 *    custom code (`failed`), though the generated tree fails too;
 * 3. otherwise the errors are confined to generated files that fail without custom code too
 *    (`inconclusive`), and the pick lands.
 * A run's `alreadyFailing` and `inconclusive` picks raise one Warning of each kind, not one per pick.
 */
export class PickVetService {
  /**
   * @param git - writes each tree out of the object store.
   * @param comparison - compares a failing merged tree's errors with its failing parent's.
   */
  constructor(
    private readonly git: GitRepositoryService,
    private readonly comparison: MergeVetComparisonService,
  ) {}

  /**
   * Judges a merged tree.
   *
   * @param vetting - the target's type check.
   * @param scope - the repository and the generated commit the merged tree carries.
   * @param merged - the merged commit.
   * @param parent - the commit the merge was made on: the integrated tip before it.
   * @returns the verdict and the merged tree's check.
   * @throws DomainException when the check cannot run at all.
   */
  async judge(
    vetting: IQueuePickVetting,
    scope: IPickVetScope,
    merged: string,
    parent: string,
  ): Promise<IMergeVetJudgement> {
    const { repositoryPath } = scope;
    const mergedCheck = (await this.checkRevision(vetting, repositoryPath, merged, [])).outcome;
    if (mergedCheck.isPassed) {
      return { verdict: MergeVetVerdict.passed, merged: mergedCheck };
    }
    const isBaseline =
      !mergedCheck.isCheckedAgainstDependency && (await this.hasBaseline(repositoryPath, parent));
    const parentCheck = isBaseline
      ? (await this.checkRevision(vetting, repositoryPath, parent, [])).outcome
      : null;
    if (parentCheck !== null && !parentCheck.isPassed) {
      return this.compareWithParent(vetting, mergedCheck, parentCheck);
    }
    const generated = await this.checkRevision(
      vetting,
      repositoryPath,
      scope.generatedCommit,
      mergedCheck.flaggedPaths,
    );
    return this.decide(generated, mergedCheck);
  }

  /**
   * Judges a failing merged tree whose parent fails too (G2, controller ruling of 2026-12-05): by
   * the errors only the merged tree prints. One the parent did not print is merge-induced
   * (`failed`) unless it follows from an unresolved third-party import (fix round 1); the rest were
   * there before (`alreadyFailing`). Unresolved-module errors and follow-ons belong to the machine,
   * so they are recorded once in the run's log, with the command for its note.
   *
   * @param vetting - the run's vetting, whose log receives the environment's errors.
   * @param merged - the merged tree's check.
   * @param parentCheck - the check of the tree the merge was made on, which fails.
   * @returns the verdict and the merged tree's check, with the reason when it failed.
   */
  private compareWithParent(
    vetting: IQueuePickVetting,
    merged: IIntegratedTreeCheckOutcome,
    parentCheck: IIntegratedTreeCheckOutcome,
  ): IMergeVetJudgement {
    for (const error of merged.unresolvedModuleErrors) {
      vetting.log.environmentErrors.add(error);
    }
    vetting.log.command = merged.command;
    const failureReason =
      merged.errors.length === 0
        ? this.comparison.findUnreadFailure(merged, parentCheck)
        : this.findNewErrorFailure(vetting, merged, parentCheck);
    return failureReason === null
      ? { verdict: MergeVetVerdict.alreadyFailing, merged }
      : { verdict: MergeVetVerdict.failed, merged, failureReason };
  }

  /**
   * Tells whether a failing merged tree prints errors its failing parent does not, as multisets, so
   * a second identical error is new. A new error that follows from an unresolved third-party import
   * (`MergeVetComparisonService.isFollowOnError`) goes to the run's log instead; when every new
   * error is one, the merge did not cause them.
   *
   * @param vetting - the run's vetting, whose log receives the follow-on errors.
   * @param merged - the merged tree's check, which fails.
   * @param parentCheck - the parent's check, which fails.
   * @returns `newErrors`, or `null` when every error is the parent's or such a follow-on.
   */
  private findNewErrorFailure(
    vetting: IQueuePickVetting,
    merged: IIntegratedTreeCheckOutcome,
    parentCheck: IIntegratedTreeCheckOutcome,
  ): MergeVetFailureReason | null {
    const newErrors = this.comparison.listExcessErrors(merged.errors, parentCheck.errors);
    const followOns = newErrors.filter((error) =>
      this.comparison.isFollowOnError(error, merged, parentCheck),
    );
    if (followOns.length < newErrors.length) {
      return MergeVetFailureReason.newErrors;
    }
    for (const error of followOns) {
      vetting.log.followOnErrors.add(error);
    }
    return null;
  }

  /**
   * Tells whether the tree a merge was made on is a baseline: it holds any file. Only an empty tree,
   * such as the empty first commit a new SDK's first pick can land on, holds no SDK, so its check
   * would fail for want of one and is skipped (controller rulings of 2026-11-22, fix rounds 1b and
   * 2). A full SDK tree with no `Stainlex-Generated-Commit` yet (a new SDK's `next` started at a
   * generated tip, ON-42; an adopted repository, ON-37) is a baseline and is checked.
   *
   * @param repositoryPath - the SDK repository's working directory.
   * @param parent - the commit the merge was made on.
   * @returns whether its tree is not empty.
   */
  private async hasBaseline(repositoryPath: string, parent: string): Promise<boolean> {
    return (await this.git.history.listRootEntries(repositoryPath, parent)).length > 0;
  }

  /**
   * Decides a failing merged tree's verdict when the tree before it passes or is empty.
   *
   * @param generated - the generated tree's check, with the merged check's flagged files it lacks:
   *   custom files, which the tree before cannot have flagged, as it passes or holds no SDK.
   * @param merged - the merged tree's check.
   * @returns `failed` when the generated tree passes, else `failed` for a failure in custom code,
   *   each with its reason, else `inconclusive`.
   */
  private decide(generated: IVettedTree, merged: IIntegratedTreeCheckOutcome): IMergeVetJudgement {
    if (generated.outcome.isPassed || generated.absentPaths.length > 0) {
      const failureReason = generated.outcome.isPassed
        ? MergeVetFailureReason.generatedCodePasses
        : MergeVetFailureReason.customFilesBroken;
      return { verdict: MergeVetVerdict.failed, merged, failureReason };
    }
    return { verdict: MergeVetVerdict.inconclusive, merged };
  }

  /**
   * Makes a run's post-merge vetting (570-V): the request's type check, its target, the collector,
   * an empty log of the picks that land unvetted, and whether a failing pick opens a review.
   *
   * @param request - the clone's target and type check: the integrated branch's run, or a config
   *   branch's (569-W).
   * @param collector - receives vetting's Warnings.
   * @param isOpeningReview - `true` on the integrated branch; `false` on a config branch, which
   *   opens no review in phase 2 (ON-61).
   * @returns the vetting every pick and a resolution of the run share.
   */
  createRun(
    request: Pick<IIntegrationChainRequest, 'target' | 'treeCheck'>,
    collector: DiagnosticCollector,
    isOpeningReview: boolean,
  ): IQueuePickVetting {
    const log = {
      alreadyFailingCommits: [],
      inconclusiveCommits: [],
      environmentErrors: new Set<string>(),
      followOnErrors: new Set<string>(),
      command: '',
    };
    return { check: request.treeCheck, target: request.target, collector, log, isOpeningReview };
  }

  /**
   * Tells whether a review lets integration go on: it is merged, and, for a post-merge vetting
   * review, its resolution passes before the integrated branch moves to it (controller ruling of
   * 2026-11-21).
   *
   * @param vetting - the run's vetting; receives `Repo/MergeVetFailed` for a failing resolution.
   * @param request - the clone and its integrated branch.
   * @param review - the review.
   * @param isChecked - whether the integrated branch already contains the merged resolution and
   *   the review's record names it as checked (ON-45): it is not vetted again (fix round 2).
   * @returns `false` while the review is unmerged, or merged with a resolution that still fails.
   * @throws DomainException when the check cannot run at all.
   */
  async isReviewReady(
    vetting: IQueuePickVetting,
    request: IIntegrationChainRequest,
    review: IConflictReviewState,
    isChecked: boolean,
  ): Promise<boolean> {
    if (review.mergedTip === null || !review.isMergeVetReview || isChecked) {
      return review.mergedTip !== null;
    }
    const scope: IPickVetScope = {
      repositoryPath: request.repositoryPath,
      integratedBranch: request.integratedBranch,
      generatedCommit: review.conflictingCommit,
    };
    return this.vetResolution(vetting, scope, review.mergedTip, `${review.openingMerge}^1`);
  }

  /**
   * Vets a merged post-merge vetting review's resolution before the integrated branch moves to it
   * (controller ruling of 2026-11-21).
   *
   * @param vetting - the run's vetting.
   * @param scope - the repository, the integrated branch and the review's generated commit.
   * @param resolution - the review's merged tip.
   * @param base - the integrated tip the review was opened on.
   * @returns whether integration may resume from it: `false` after raising `Repo/MergeVetFailed`
   *   when the merge still breaks the build; an unvetted resolution is logged for the run's Warning.
   * @throws DomainException when the check cannot run at all.
   */
  private async vetResolution(
    vetting: IQueuePickVetting,
    scope: IPickVetScope,
    resolution: string,
    base: string,
  ): Promise<boolean> {
    const judgement = await this.judge(vetting, scope, resolution, base);
    if (judgement.verdict === MergeVetVerdict.failed) {
      vetting.collector.add(this.describeFailure(vetting, scope, judgement, true));
      return false;
    }
    if (judgement.verdict !== MergeVetVerdict.passed) {
      this.recordLanded(vetting.log, judgement, scope.generatedCommit);
    }
    return true;
  }

  /**
   * Records a pick that landed unvetted in the run's log.
   *
   * @param log - the run's log.
   * @param judgement - an `alreadyFailing` or `inconclusive` judgement.
   * @param generatedCommit - the pick's generated commit.
   */
  recordLanded(log: IPickVetLog, judgement: IMergeVetJudgement, generatedCommit: string): void {
    const commits =
      judgement.verdict === MergeVetVerdict.alreadyFailing
        ? log.alreadyFailingCommits
        : log.inconclusiveCommits;
    commits.push(generatedCommit);
    log.command = judgement.merged.command;
  }

  /**
   * Raises the run's Warnings for the picks that landed unvetted, one per kind, and empties the log.
   *
   * @param vetting - the target and the collector.
   * @param log - the run's log.
   * @param integratedBranch - the integrated branch, by name.
   */
  reportLanded(vetting: IQueuePickVetting, log: IPickVetLog, integratedBranch: string): void {
    const where = `'${integratedBranch}'`;
    const { command } = log;
    if (log.alreadyFailingCommits.length > 0) {
      vetting.collector.add(
        this.toWarning(
          vetting,
          'Repo/MergeVetAlreadyFailing',
          `${where} already fails the ${vetting.target} type check (${command}) before generated ` +
            `commit(s) ${log.alreadyFailingCommits.join(', ')}, so the merge did not cause it and ` +
            'they landed unvetted.',
          `Fix the type errors on ${where}; the next build vets its picks again.`,
        ),
      );
    }
    log.alreadyFailingCommits.splice(0);
    if (log.inconclusiveCommits.length > 0) {
      vetting.collector.add(
        this.toWarning(
          vetting,
          'Repo/MergeVetInconclusive',
          `Generated commit(s) ${log.inconclusiveCommits.join(', ')} fail the ${vetting.target} ` +
            `type check (${command}) only in generated files that fail without custom code too, so ` +
            'the merges cannot be vetted here and they landed unvetted.',
          `Run the ${vetting.target} type check on ${where} with the SDK's dependencies installed.`,
        ),
      );
    }
    log.inconclusiveCommits.splice(0);
    if (log.environmentErrors.size > 0) {
      vetting.collector.add(this.describeEnvironment(vetting, log, where));
    }
    log.environmentErrors.clear();
    log.followOnErrors.clear();
  }

  /**
   * Builds `Repo/MergeVetEnvironment`: the unresolved-module errors left out of vetting, then the
   * unknown or untyped errors in files whose third-party import is unresolved (G2 round 2, fix
   * round 2).
   *
   * @param vetting - the target.
   * @param log - the run's log, with the command the errors were printed by.
   * @param where - the integrated branch, quoted.
   * @returns the Note.
   */
  private describeEnvironment(
    vetting: IQueuePickVetting,
    log: IPickVetLog,
    where: string,
  ): IDiagnostic {
    const followOn =
      log.followOnErrors.size === 0
        ? ''
        : '\nThese errors, of an unknown or untyped kind, are in files whose third-party import ' +
          `is unresolved, so they follow from it and were left out too:\n${[...log.followOnErrors].sort().join('\n')}`;
    return this.toNote(
      vetting,
      'Repo/MergeVetEnvironment',
      `The ${vetting.target} type check (${log.command}) cannot resolve modules on this machine, ` +
        `so these errors were left out of vetting ${where}'s picks:\n` +
        `${[...log.environmentErrors].sort().join('\n')}${followOn}`,
      `Install the SDK's dependencies where the ${vetting.target} type check resolves them (for ` +
        'Python, in the interpreter its command names) so the next build vets code that imports ' +
        'them.',
    );
  }

  /**
   * Builds `Repo/MergeVetFailed` for a merge that broke the build. On a config branch, whose run
   * opens no review (ON-61), it says the pick stops the queue and points at the hand route that
   * `configBranchConflict` gives.
   *
   * @param vetting - the target, and whether a failing pick opens a review.
   * @param scope - the integrated branch and the generated commit.
   * @param judgement - the `failed` judgement: the merged tree's check, whose command, files and
   *   output the message quotes, and why it failed, which the message words (G2 round 2).
   * @param isResolution - whether the merged tree is a review's resolution rather than a pick.
   * @returns the Warning.
   */
  describeFailure(
    vetting: IQueuePickVetting,
    scope: IPickVetScope,
    judgement: IMergeVetFailure,
    isResolution: boolean,
  ): IDiagnostic {
    const { merged, failureReason } = judgement;
    const { generatedCommit, integratedBranch } = scope;
    const subject = isResolution
      ? `The merged review of generated commit ${generatedCommit} still fails`
      : `Generated commit ${generatedCommit} merges cleanly onto '${integratedBranch}', but the ` +
        'merged code fails';
    const reason = mergeVetFailureReasons[failureReason];
    let outcome = `${reason} and the commit goes to a conflict review instead of landing.`;
    if (isResolution) {
      outcome = `, so '${integratedBranch}' does not move and the review stays open.`;
    } else if (!vetting.isOpeningReview) {
      outcome =
        `${reason}; the commit does not land and the queue stops there (ON-61: a config branch ` +
        'opens no review).';
    }
    const fix = vetting.isOpeningReview
      ? `Fix the flagged files on '${integratedConflictBranch}' (custom code may change there), ` +
        'then merge the review.'
      : `Follow the hand route the configBranchConflict error gives: cherry-pick ${generatedCommit} ` +
        `onto '${integratedBranch}' in a separate worktree, fix the flagged files there (custom ` +
        'code included), and build again.';
    return this.toWarning(
      vetting,
      'Repo/MergeVetFailed',
      `${subject} the ${vetting.target} type check (${merged.command})${this.describeFlagged(merged)}${outcome}\n${merged.outputExcerpt}`,
      fix,
    );
  }

  /**
   * Names the files a failing check flagged, and says when no error could be read from its output.
   *
   * @param merged - the merged tree's check.
   * @returns ` in <files>`, then ` (no error could be read from its output)` when none was; empty
   *   when neither applies.
   */
  private describeFlagged(merged: IIntegratedTreeCheckOutcome): string {
    const isUnread = merged.errors.length === 0 && merged.unresolvedModuleErrors.length === 0;
    const files = merged.flaggedPaths.length === 0 ? '' : ` in ${merged.flaggedPaths.join(', ')}`;
    return isUnread ? `${files} (no error could be read from its output)` : files;
  }

  /**
   * Type-checks one commit's tree, written to a scratch directory that is removed afterwards.
   *
   * @param vetting - the target's type check.
   * @param repositoryPath - the SDK repository's working directory.
   * @param revision - the commit whose tree is checked.
   * @param probedPaths - repo-relative paths to look up in the tree while it exists.
   * @returns how the check ended, and which probed paths the tree lacks.
   */
  private async checkRevision(
    vetting: IQueuePickVetting,
    repositoryPath: string,
    revision: string,
    probedPaths: readonly string[],
  ): Promise<IVettedTree> {
    const treeDirectory = await mkdtemp(join(tmpdir(), 'stainlex-merge-vet-'));
    try {
      await this.git.archiveRevision(repositoryPath, revision, treeDirectory);
      const outcome = await vetting.check.check({ target: vetting.target, treeDirectory });
      const absentPaths = probedPaths.filter((path) => !existsSync(join(treeDirectory, path)));
      return { outcome, absentPaths };
    } finally {
      await rm(treeDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Builds one of vetting's Warnings, F37's.
   *
   * @param vetting - the target.
   * @param code - the code.
   * @param message - the message.
   * @param fix - what to do.
   * @returns the diagnostic.
   */
  private toWarning(
    vetting: IQueuePickVetting,
    code: string,
    message: string,
    fix: string,
  ): IDiagnostic {
    return {
      code,
      severity: DiagnosticSeverity.warning,
      message: message.trimEnd(),
      location: { spec: null, config: null, surface: null },
      target: vetting.target,
      fix,
    };
  }

  /**
   * Builds vetting's environment Note: a Warning's shape at Note severity.
   *
   * @param vetting - the target.
   * @param code - the code.
   * @param message - the message.
   * @param fix - what to do.
   * @returns the diagnostic.
   */
  private toNote(
    vetting: IQueuePickVetting,
    code: string,
    message: string,
    fix: string,
  ): IDiagnostic {
    return { ...this.toWarning(vetting, code, message, fix), severity: DiagnosticSeverity.note };
  }
}
