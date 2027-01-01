import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  codegenBranchPrefix,
  integratedBranchPrefix,
} from '../constants/config-branch.constant.js';
import {
  defaultReleaseBranch,
  generatedConflictBranch,
  integratedConflictBranch,
  nextBranch,
} from '../constants/conflict-review.constant.js';
import { generatedBranch, productionRemote } from '../constants/generated-commit.constant.js';
import { ConfigBranchStep } from '../enums/config-branch-step.enum.js';
import { ConfigBranchConflictException } from '../exceptions/config-branch-conflict.exception.js';
import { ConfigBranchRefusedException } from '../exceptions/config-branch-refused.exception.js';
import type { IBranchUpdate } from '../interfaces/i-branch-update.js';
import type { IConfigBranchMergeOptions } from '../interfaces/i-config-branch-merge-options.js';
import type { IConfigBranchNames } from '../interfaces/i-config-branch-names.js';
import type { IConfigBranchRequest } from '../interfaces/i-config-branch-request.js';
import type { IConfigBranchTips } from '../interfaces/i-config-branch-tips.js';
import type { ICustomCodeInvariantRequest } from '../interfaces/i-custom-code-invariant-request.js';
import type { IIntegrationChainParts } from '../interfaces/i-integration-chain-parts.js';
import type { IQueuePickOutcome } from '../interfaces/i-queue-pick-outcome.js';
import type { IQueuePickVetting } from '../interfaces/i-queue-pick-vetting.js';
import type { IIntegratedTreeCheck } from '../ports/integrated-tree-check.port.js';
import { ConfigBranchCopyService } from './config-branch-copy.service.js';
import { ConfigBranchPublicationService } from './config-branch-publication.service.js';
import type { ConflictResolutionService } from './conflict-resolution.service.js';

/**
 * Builds and merges a config branch `<B>` on F37's three-branch layering (F37 branch table; F40):
 * `codegen/<B>` holds its generated output, `integrated/<B>` carries that output with the custom
 * code inherited from the parent, and `<B>` adds the branch's own custom code.
 *
 * @remarks
 * - `codegen/<B>` starts at the generated commit the parent carries, and `integrated/<B>` at the
 *   parent's tip, so the first queue of `integrated/<B>` is exactly the config branch's own
 *   generated commits. Both are created only where neither the clone nor `origin` has them.
 * - Generated commits reach `integrated/<B>` through the merge chain's cherry-pick, where the AST
 *   merge settles a conflict it can (M6b), and the custom-code invariant then runs on `integrated/<B>` exactly as on `next` (P5).
 *   Each merged pick passes post-merge vetting first, with the integrated branch's verdict order
 *   (570-V, 569-W); a pick it refuses stops the queue like a conflict.
 * - `<B>` belongs to humans: it is created at `integrated/<B>`'s tip, fast-forwarded only while it
 *   holds no commit of its own and is not checked out, and otherwise never moved.
 * - Merging `<B>` copies its own custom code onto the parent, once per branch in phase 2 (ON-64):
 *   a git merge would bring `codegen/<B>`'s generated output with it, and copying again what was
 *   copied could undo the parent's later changes to it. The copy is checked hunk by hunk with the
 *   invariant's counted comparison, and reset on a mismatch.
 * - A conflict here opens no conflict review (ON-61): the conflicting commit does not land, and the
 *   refusal says what moved before it. What a human then resolves on `integrated/<B>` is not asked for
 *   again when `<B>` is merged (`ConfigBranchResolutionService`, F37 acceptance 4).
 *
 * Stainlex-own, UNCONFIRMED against Stainless: the fork points, the copy and its trailer.
 */
export class ConfigBranchService {
  /** Copies `<B>`'s own custom code onto the parent and checks the copy. */
  private readonly copying: ConfigBranchCopyService;

  /** Carries the three branches to and from `origin`, for a run on another runner. */
  readonly publication: ConfigBranchPublicationService;

  /**
   * @param parts - git, the branches, the merge chain, the invariant and the conflict review.
   * @param conflictResolution - the AST merge that settles a pick's unmerged files.
   */
  constructor(
    private readonly parts: IIntegrationChainParts,
    private readonly conflictResolution: ConflictResolutionService,
  ) {
    this.copying = new ConfigBranchCopyService(parts);
    this.publication = new ConfigBranchPublicationService(parts);
  }

  /**
   * Makes sure `codegen/<B>` and `integrated/<B>` exist before a build commits onto `codegen/<B>`,
   * creating a local branch from `origin`'s copy when only that exists, else at its fork point.
   *
   * @param request - the clone, the config branch and its parent.
   * @returns the three branch names.
   * @throws ConfigBranchRefusedException when `<B>` is a branch stainlex owns.
   * @throws IntegrationBaseNotFoundException when the parent shares no history with `generated`.
   * @throws GitCommandFailedException when git cannot run, or a branch appears meanwhile.
   */
  async prepare(request: IConfigBranchRequest): Promise<IConfigBranchNames> {
    const names = await this.resolveNames(request);
    const { repositoryPath, parentBranch } = request;
    const { generatedBranchService, mergeChain, git, branches } = this.parts;
    const updates: IBranchUpdate[] = [];
    const isAbsentEverywhere = async (branch: string): Promise<boolean> =>
      !(await generatedBranchService.ensureLocalBranch(repositoryPath, branch, productionRemote));
    if (await isAbsentEverywhere(names.codegenBranch)) {
      // A fresh clone, as on a CI runner, has `generated` on `origin` only.
      await generatedBranchService.ensureLocalBranch(
        repositoryPath,
        generatedBranch,
        productionRemote,
      );
      const carried = await mergeChain.findQueueBase(repositoryPath, parentBranch, generatedBranch);
      updates.push({ branch: names.codegenBranch, expectedTip: null, target: carried });
    }
    if (await isAbsentEverywhere(names.integratedBranch)) {
      const parentTip = await git.resolveRevision(repositoryPath, `refs/heads/${parentBranch}`);
      updates.push({ branch: names.integratedBranch, expectedTip: null, target: parentTip });
    }
    if (updates.length > 0) {
      await branches.updateBranches(repositoryPath, updates);
    }
    return names;
  }

  /**
   * Carries `codegen/<B>`'s queued commits onto `integrated/<B>`, checks the custom code there, and
   * brings `<B>` along while it holds no commit of its own.
   *
   * @param request - the clone, the config branch and its parent.
   * @param committedCodegen - what this build committed on `codegen/<B>`, or `null` for nothing.
   * @param treeCheck - the target's type check, which every pick passes before it lands, exactly
   *   as on the integrated branch (570-V, 569-W).
   * @param collector - receives `Repo/CustomCodeChanged`, `Repo/SemanticMergeApplied` for each
   *   file the AST merge settled once its pick has landed, and post-merge vetting's
   *   `Repo/MergeVetFailed`, `Repo/MergeVetAlreadyFailing` and `Repo/MergeVetInconclusive`.
   * @returns `false` when the invariant failed (both branches reset, `<B>` not moved), else `true`.
   * @throws ConfigBranchConflictException when a pick conflicts or fails post-merge vetting. The
   *   picks before it have landed and passed the invariant, `<B>` may have been fast-forwarded with
   *   them, and the message says which (ON-61).
   * @throws DomainException when the type check cannot run at all; `integrated/<B>` is set back to
   *   its tip before the run first, so no pick escapes the invariant (570-V ruling I4).
   * @throws GitCommandFailedException when git cannot run, or a branch is checked out or moved.
   */
  async integrate(
    request: IConfigBranchRequest,
    committedCodegen: string | null,
    treeCheck: IIntegratedTreeCheck,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const names = await this.resolveNames(request);
    const { repositoryPath } = request;
    const integratedRef = `refs/heads/${names.integratedBranch}`;
    const previousIntegrated = await this.parts.git.resolveRevision(repositoryPath, integratedRef);
    const generatedResetTarget = await this.findCodegenResetTarget(
      request,
      names,
      committedCodegen,
    );
    const vetting = this.parts.mergeChain.vetting.createRun(
      { target: request.target, treeCheck },
      collector,
      false,
    );
    const picked = await this.pickCodegenQueue(request, names, previousIntegrated, vetting);
    const invariantRequest: ICustomCodeInvariantRequest = {
      repositoryPath,
      generatedBranch: names.codegenBranch,
      integratedBranch: names.integratedBranch,
      previousGenerated: picked.base,
      previousIntegrated,
      newGenerated: picked.newGenerated,
      generatedResetTarget,
      releaseManagedPaths: [],
      resolvedPaths: picked.resolvedPaths,
      isClosingReview: false,
      isAcceptingCustomOnlyHunks: false,
    };
    if (
      picked.landed.length > 0 &&
      !(await this.parts.invariant.check(invariantRequest, collector)).isHeld
    ) {
      return false;
    }
    const isConfigBranchAdvanced = await this.advanceConfigBranch(repositoryPath, names);
    this.assertPickedWhole(request, picked, isConfigBranchAdvanced);
    return true;
  }

  /**
   * Merges `<B>` into its parent, once (ON-64): copies `<B>`'s own custom code,
   * `diff(integrated/<B>, <B>)`, onto the parent as one commit carrying
   * `Stainlex-Config-Branch-Commit: <B> <B's tip>`, then checks that exactly that code arrived.
   *
   * The copy passes post-merge vetting before the parent moves to it (the G2 verdict order of the
   * integrated branch's picks, F37 task 569-W follow-up): a copy that breaks the type check does not
   * land and, as a conflict does, stops with `configBranchConflict` and opens no review (ON-61).
   * Under `isPushing` the parent is then pushed, fast-forward only.
   *
   * @param request - the clone, the config branch and its parent.
   * @param options - the target's type check, and whether the parent is pushed afterwards.
   * @param collector - receives `Repo/ConfigBranchRecordUnreadable`, `Repo/CustomCodeChanged`, and
   *   post-merge vetting's `Repo/MergeVetFailed`, `Repo/MergeVetAlreadyFailing`,
   *   `Repo/MergeVetInconclusive` and `Repo/MergeVetEnvironment`.
   * @returns `false` when the copy changed anything else (the parent reset to its previous tip,
   *   nothing pushed), else `true`, including when there was nothing to copy (no commit is made then).
   * @throws ConfigBranchRefusedException, checked in this order: when git refuses the name, while
   *   a conflict review is open, when `<B>` or `integrated/<B>` is missing, when it was merged
   *   before (ON-64), when `<B>` lacks `integrated/<B>`'s tip, or when `<B>` holds a merge from
   *   another branch (ON-63).
   * @throws ConfigBranchConflictException when the copy conflicts or fails post-merge vetting; the
   *   parent has not moved.
   * @throws DomainException when the type check cannot run at all; the parent has not moved.
   * @throws GitCommandFailedException when git cannot run, or the parent is checked out or moved.
   * @throws PushRejectedException when `origin` rejects every push attempt.
   */
  async mergeIntoParent(
    request: IConfigBranchRequest,
    options: IConfigBranchMergeOptions,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const names = await this.resolveNames(request);
    const tips = await this.requireMergeable(request, names, collector);
    const isHeld = await this.copying.copy(request, tips, options.treeCheck, collector);
    if (isHeld && options.isPushing) {
      await this.parts.git.pushFastForward(request.repositoryPath, productionRemote, [
        request.parentBranch,
      ]);
    }
    return isHeld;
  }

  /**
   * Cherry-picks `codegen/<B>`'s queue onto `integrated/<B>` as the integrated branch's run does:
   * the AST merge settles what it can, and each merged pick passes the type check before it lands.
   *
   * @param request - the clone and its target.
   * @param names - the three branches.
   * @param previousIntegrated - `integrated/<B>`'s tip before the run, set back to on a throw.
   * @param vetting - the run's vetting, whose collector also receives `Repo/SemanticMergeApplied`
   *   for each file the AST merge settled, once its pick has landed.
   * @returns how the queue ended.
   * @throws DomainException when the type check cannot run, after `integrated/<B>` is set back.
   */
  private pickCodegenQueue(
    request: IConfigBranchRequest,
    names: IConfigBranchNames,
    previousIntegrated: string,
    vetting: IQueuePickVetting,
  ): Promise<IQueuePickOutcome> {
    const { repositoryPath } = request;
    const { mergeChain } = this.parts;
    const { collector } = vetting;
    const picking = mergeChain.pickQueue(
      repositoryPath,
      names.integratedBranch,
      names.codegenBranch,
      {
        onPicked: null,
        resolution: {
          resolver: this.conflictResolution.createResolver(request.target, collector),
          collector,
        },
        vetting,
      },
    );
    return picking.catch(async (error: unknown) => {
      await mergeChain.restoreTip(repositoryPath, names.integratedBranch, previousIntegrated);
      throw error;
    });
  }

  /**
   * Finds where a failed invariant sets `codegen/<B>` back: its tip before this build, so commits
   * still queued on it are never dropped.
   *
   * @param request - the clone.
   * @param names - the three branches.
   * @param committedCodegen - what this build committed on `codegen/<B>`, or `null` for nothing.
   * @returns the parent of this build's commit, else `codegen/<B>`'s tip.
   */
  private async findCodegenResetTarget(
    request: IConfigBranchRequest,
    names: IConfigBranchNames,
    committedCodegen: string | null,
  ): Promise<string> {
    const { repositoryPath } = request;
    const codegenBefore =
      committedCodegen === null
        ? null
        : await this.parts.branches.findTip(repositoryPath, `${committedCodegen}^`);
    return (
      codegenBefore ??
      (await this.parts.git.resolveRevision(repositoryPath, `refs/heads/${names.codegenBranch}`))
    );
  }

  /**
   * Throws when a pick conflicted, saying exactly what landed and moved before it (ON-61).
   *
   * @param request - the clone and the config branch.
   * @param picked - how the queue ended.
   * @param isConfigBranchAdvanced - whether `<B>` was created or fast-forwarded.
   * @throws ConfigBranchConflictException when the queue stopped at a conflict.
   */
  private assertPickedWhole(
    request: IConfigBranchRequest,
    picked: IQueuePickOutcome,
    isConfigBranchAdvanced: boolean,
  ): void {
    if (picked.conflict === null) {
      return;
    }
    throw new ConfigBranchConflictException(request.repositoryPath, {
      step: ConfigBranchStep.integrate,
      configBranch: request.configBranch,
      destination: `${integratedBranchPrefix}${request.configBranch}`,
      conflictingCommit: picked.conflict.conflictingCommit,
      conflictingPaths: picked.conflict.conflictingPaths,
      landedCommits: picked.landed,
      isConfigBranchAdvanced,
      copyBase: null,
      isMergeVetFailure: picked.conflict.isMergeVetFailure,
    });
  }

  /**
   * Names the three branches of `<B>`, refusing a name stainlex owns.
   *
   * @param request - the config branch and its parent.
   * @returns `codegen/<B>`, `integrated/<B>` and `<B>`.
   * @throws ConfigBranchRefusedException when git refuses `<B>` as a branch name, or `<B>` is
   *   `generated`, the parent, `next`, `main`, a review branch, or starts with `codegen/` or
   *   `integrated/`.
   */
  private async resolveNames(request: IConfigBranchRequest): Promise<IConfigBranchNames> {
    const { configBranch } = request;
    const owned = [
      generatedBranch,
      request.parentBranch,
      nextBranch,
      defaultReleaseBranch,
      integratedConflictBranch,
      generatedConflictBranch,
    ];
    const isOwned =
      owned.includes(configBranch) ||
      configBranch.startsWith(codegenBranchPrefix) ||
      configBranch.startsWith(integratedBranchPrefix);
    if (!(await this.parts.branches.isValidBranchName(request.repositoryPath, configBranch))) {
      throw ConfigBranchRefusedException.invalidName(request);
    }
    if (isOwned) {
      throw new ConfigBranchRefusedException(
        request.repositoryPath,
        configBranch,
        'stainlex owns a branch of that name; a config branch needs a name of its own',
      );
    }
    return {
      codegenBranch: `${codegenBranchPrefix}${configBranch}`,
      integratedBranch: `${integratedBranchPrefix}${configBranch}`,
      configBranch,
    };
  }

  /**
   * Creates `<B>` at `integrated/<B>`'s tip when neither the clone nor `origin` has it, and
   * fast-forwards it there while it holds no commit of its own and is not checked out.
   *
   * @param repositoryPath - the clone's working directory.
   * @param names - the three branches.
   * @returns whether `<B>` was created or moved.
   */
  private async advanceConfigBranch(
    repositoryPath: string,
    names: IConfigBranchNames,
  ): Promise<boolean> {
    const { git, branches, generatedBranchService } = this.parts;
    const { configBranch } = names;
    const integratedRef = `refs/heads/${names.integratedBranch}`;
    const integratedTip = await git.resolveRevision(repositoryPath, integratedRef);
    if (
      !(await generatedBranchService.ensureLocalBranch(
        repositoryPath,
        configBranch,
        productionRemote,
      ))
    ) {
      await branches.updateBranches(repositoryPath, [
        { branch: configBranch, expectedTip: null, target: integratedTip },
      ]);
      return true;
    }
    const configTip = await git.resolveRevision(repositoryPath, `refs/heads/${configBranch}`);
    const canFastForward =
      configTip !== integratedTip &&
      (await branches.isAncestor(repositoryPath, configTip, integratedTip)) &&
      !(await generatedBranchService.isBranchCheckedOut(repositoryPath, configBranch));
    if (canFastForward) {
      await branches.updateBranches(repositoryPath, [
        { branch: configBranch, expectedTip: configTip, target: integratedTip },
      ]);
    }
    return canFastForward;
  }

  /**
   * Refuses a merge of `<B>` that cannot copy only `<B>`'s own custom code.
   *
   * @param request - the clone, the config branch and its parent.
   * @param names - the three branches.
   * @param collector - receives `Repo/ConfigBranchRecordUnreadable`.
   * @returns `<B>`'s tip and `integrated/<B>`'s tip.
   * @throws ConfigBranchRefusedException while a conflict review is open (a commit stainlex did not
   *   pick, landing after an unchecked resolution, would stop every later build: ON-45, ON-48), when
   *   either branch is missing, when `<B>` was merged before (ON-64, checked before the tip), when
   *   `<B>` lacks `integrated/<B>`'s tip (the copy would revert generated changes), or when
   *   `<B>` holds a merge from another branch since its fork (ON-63: its own custom code cannot be
   *   told apart; merging `integrated/<B>` into it is fine).
   */
  private async requireMergeable(
    request: IConfigBranchRequest,
    names: IConfigBranchNames,
    collector: DiagnosticCollector,
  ): Promise<IConfigBranchTips> {
    const { repositoryPath, configBranch } = request;
    const { branches, conflictReview } = this.parts;
    const refuse = (reason: string): ConfigBranchRefusedException =>
      new ConfigBranchRefusedException(repositoryPath, configBranch, reason);
    if ((await conflictReview.readState(repositoryPath)) !== null) {
      throw refuse(`a conflict review into '${integratedConflictBranch}' is open; merge it first`);
    }
    const [configTip, integratedTip] = await Promise.all([
      branches.findTip(repositoryPath, `refs/heads/${configBranch}`),
      branches.findTip(repositoryPath, `refs/heads/${names.integratedBranch}`),
    ]);
    if (configTip === null || integratedTip === null) {
      throw refuse(`it has not been built yet; build it before merging it`);
    }
    await this.copying.assertNotMerged(request, configTip, collector);
    if (!(await branches.isAncestor(repositoryPath, integratedTip, configTip))) {
      throw refuse(
        `it lacks the tip of '${names.integratedBranch}'; merge that branch into it first`,
      );
    }
    if (!(await branches.isLinearSince(repositoryPath, integratedTip, configTip))) {
      throw ConfigBranchRefusedException.notLinear(request);
    }
    return { configTip, integratedTip };
  }
}
