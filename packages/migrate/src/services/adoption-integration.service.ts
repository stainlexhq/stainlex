import {
  configHashTrailerKey,
  generatedBranch,
  generatedConflictBranch,
  generatorTrailerKey,
  type IGitCommitMessage,
  integratedConflictBranch,
  specHashTrailerKey,
} from '@stainlex/repo';

import { publicSurfaceDriftCode } from '../constants/adoption-drift.constant.js';
import {
  adoptionCommitSubject,
  driftClassLabels,
  driftSummaryOrder,
} from '../constants/adoption-integration.constant.js';
import { AdoptionConflictBranchesException } from '../exceptions/adoption-conflict-branches.exception.js';
import { AdoptionPublicDriftException } from '../exceptions/adoption-public-drift.exception.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';
import type { IAdoptionDrift } from '../interfaces/i-adoption-drift.js';
import type { IAdoptionIntegration } from '../interfaces/i-adoption-integration.js';
import type { IAdoptionIntegrationParts } from '../interfaces/i-adoption-integration-parts.js';
import type { IAdoptionIntegrationRequest } from '../interfaces/i-adoption-integration-request.js';
import type { IAdoptionInputPinning } from '../interfaces/i-adoption-input-pinning.js';
import { describeAcceptedChanges } from './accepted-drift-text.js';

/**
 * Step 5 of `stainlex adopt` (repo adoption §4 steps 4–5, M7 design §3.3 step 5): commits G1 onto
 * `generated` as a child of G0, then carries the drift D onto the integrated branch through M6's
 * merge chain, all in the scratch clone.
 *
 * @remarks
 * - **Refusals first, before anything is written.** Public-surface drift blocks adoption before G1
 *   (repo adoption §4 step 3). Stainless's merge-conflict branches, which §6 step 2 archives, are
 *   refused while any copy remains, because adoption's own conflict review reuses their names.
 * - **G1.** One commit, parent G0, tree T1 exactly as the drift classification read it (the working
 *   tree staged over G0), authored by `--bot-identity`. The committer is stainlex's fixed git
 *   identity (UNCONFIRMED: Stainless's own committer is not recorded). Its message is
 *   `chore(internal): adopt stainlex generator`, a body with the stainlex version, the rung trace
 *   and the drift summary, and M6's three trailers (`Stainlex-Generator`, `Stainlex-Spec-Hash` and
 *   `Stainlex-Config-Hash`, with the raw-byte MD5s of S and C), so M6's queue and its idempotent
 *   no-op work on the first build after adoption (M7 migration plan, resolution 1). A T1 equal to
 *   G0 still commits, empty: N1 must carry `Stainlex-Generated-Commit`, or the next build would read
 *   its queue from a merge base far below G0 (a stainlex choice, UNCONFIRMED).
 * - **D onto the integrated branch.** G1 alone is cherry-picked onto N0 with the AST merge as the
 *   resolver; the pick keeps G1's message and author and adds `Stainlex-Generated-Commit: <G1>`. The
 *   queue is not used: a Stainless integrated branch carries no trailer, so its base would fall back
 *   to a merge base below G0 and re-pick history.
 * - **A conflict** the AST merge does not settle leaves the integrated branch at N0 and creates
 *   M6's two conflict branches (base G0, head G1), so `stainlex build --integrate --resume` resumes
 *   from the merged review as it does for any build. {@link requestConflictReview} then opens the
 *   one adoption conflict PR; it is separate so `--push` (task 626) can push the branches first.
 * - Nothing here pushes, and no branch is overwritten: every move is compare-and-swapped.
 */
export class AdoptionIntegrationService {
  /**
   * @param parts - git, the branches, the merge chain, the AST merge and the conflict review.
   */
  constructor(private readonly parts: IAdoptionIntegrationParts) {}

  /**
   * Commits G1 and cherry-picks it onto the integrated branch.
   *
   * @param request - the clone holding T1, its layout, the bot, the inputs and the drift.
   * @returns G0, G1, N0, and N1 or the conflict whose branches now exist.
   * @throws AdoptionPublicDriftException when the drift touches the public surface; nothing is
   *   committed.
   * @throws AdoptionConflictBranchesException when the layout lists a Stainless merge-conflict
   *   branch, local or remote-tracking; nothing is committed.
   * @throws GitCommandFailedException when git cannot write the clone, a branch moved meanwhile, or
   *   a conflict branch already exists (nothing is replaced).
   */
  async integrate(request: IAdoptionIntegrationRequest): Promise<IAdoptionIntegration> {
    this.assertAdoptable(request);
    const { clonePath, layout } = request;
    const { gitRepositoryService, mergeChainService } = this.parts;
    const [baseGenerated, baseIntegrated] = await Promise.all([
      gitRepositoryService.resolveRevision(clonePath, layout.generatedRef),
      gitRepositoryService.resolveRevision(clonePath, layout.integratedRef),
    ]);
    const adoptedGenerated = await this.commitAdoptedGenerated(request, baseGenerated);
    await this.moveBranch(clonePath, layout.integratedBranch, baseIntegrated, null);
    const outcome = await mergeChainService.integrate(
      clonePath,
      layout.integratedBranch,
      adoptedGenerated,
      {
        onPicked: null,
        resolution: {
          resolver: this.parts.conflictResolutionService.createResolver(
            request.target,
            request.collector,
          ),
          collector: request.collector,
        },
        vetting: null,
      },
    );
    const integration = { baseGenerated, adoptedGenerated, baseIntegrated };
    if (outcome.commit === null) {
      const conflict = {
        previousGenerated: baseGenerated,
        conflictingCommit: adoptedGenerated,
        conflictingPaths: outcome.conflictingPaths,
        isMergeVetFailure: false,
      };
      await this.parts.conflictReviewService.open(clonePath, layout.integratedBranch, conflict);
      return { ...integration, adoptedIntegrated: null, conflict, resolvedPaths: [] };
    }
    outcome.notes.forEach((note) => request.collector.add(note));
    const { resolvedPaths } = outcome;
    return { ...integration, adoptedIntegrated: outcome.commit, conflict: null, resolvedPaths };
  }

  /**
   * Opens the one adoption conflict PR, from the conflicting G1 into the integrated branch with G0
   * merged in, or finds it when already open, and raises `Repo/ConflictPrOpened`.
   *
   * @param request - the clone, its layout, the target and the collector.
   * @param integration - what {@link integrate} returned.
   * @param acceptedChanges - the accepted differences of the public surface, which the PR lists.
   * @returns once the request is open; at once when D applied with no conflict.
   * @remarks Call it once per run: the request is found rather than reopened, but every call raises
   *   `Repo/ConflictPrOpened` again.
   */
  async requestConflictReview(
    request: Pick<IAdoptionIntegrationRequest, 'layout' | 'target' | 'collector'>,
    integration: IAdoptionIntegration,
    acceptedChanges: readonly IAcceptedSurfaceChange[],
  ): Promise<void> {
    if (integration.conflict === null) {
      return;
    }
    await this.parts.conflictReviewService.requestReview(
      {
        target: request.target,
        integratedBranch: request.layout.integratedBranch,
      },
      integration.conflict,
      request.collector,
      describeAcceptedChanges(acceptedChanges),
    );
  }

  /**
   * Refuses an adoption step 5 must not write: public-surface drift, or Stainless's merge-conflict
   * branches still present.
   *
   * @param request - the drift and the layout.
   * @throws AdoptionPublicDriftException when the drift touches the public surface.
   * @throws AdoptionConflictBranchesException when the layout lists a merge-conflict branch.
   */
  private assertAdoptable(request: IAdoptionIntegrationRequest): void {
    if (request.drift.hasPublicDrift) {
      throw new AdoptionPublicDriftException(publicSurfaceDriftCode);
    }
    const leftoverBranches = [generatedConflictBranch, integratedConflictBranch]
      .filter((branch) => request.layout.workingBranches.includes(branch))
      .sort();
    if (leftoverBranches.length > 0) {
      throw new AdoptionConflictBranchesException(leftoverBranches);
    }
  }

  /**
   * Commits T1 as G1, the only child of G0, and points `generated` at it.
   *
   * @param request - the clone holding T1, the bot and what the message records.
   * @param baseGenerated - G0.
   * @returns G1.
   */
  private async commitAdoptedGenerated(
    request: IAdoptionIntegrationRequest,
    baseGenerated: string,
  ): Promise<string> {
    const adoptedGenerated = await this.parts.gitRepositoryService.clones.commitWorkingTree(
      request.clonePath,
      baseGenerated,
      this.buildMessage(request),
      request.botIdentity,
    );
    await this.moveBranch(request.clonePath, generatedBranch, baseGenerated, adoptedGenerated);
    return adoptedGenerated;
  }

  /**
   * Points a local branch at a commit, or creates it at the commit it is read through when only a
   * remote-tracking copy exists, compare-and-swapped so a branch that moved is never overwritten.
   *
   * @param clonePath - the scratch clone.
   * @param branch - the local branch, by name.
   * @param expectedTip - where the layout read it: G0 or N0.
   * @param target - the commit it moves to, or `null` to leave an existing branch where it is.
   * @returns once the local branch exists at its target.
   */
  private async moveBranch(
    clonePath: string,
    branch: string,
    expectedTip: string,
    target: string | null,
  ): Promise<void> {
    const { gitBranchService } = this.parts;
    const localTip = await gitBranchService.findTip(clonePath, `refs/heads/${branch}`);
    if (localTip !== null && target === null) {
      return;
    }
    await gitBranchService.updateBranches(clonePath, [
      {
        branch,
        expectedTip: localTip === null ? null : expectedTip,
        target: target ?? expectedTip,
      },
    ]);
  }

  /**
   * Writes G1's message: the subject, a body with the stainlex version, the rung trace and the
   * drift summary, and the three trailers. No body line opens with a commit type or says
   * `BREAKING CHANGE`, so a release tool reading the body never bumps the version for it.
   *
   * @param request - the version, the candidate's MD5s, the rung trace and the drift.
   * @returns the message.
   */
  private buildMessage(request: IAdoptionIntegrationRequest): IGitCommitMessage {
    const { generatorVersion, candidate } = request;
    const text = [
      adoptionCommitSubject,
      '',
      `Stainlex version: ${generatorVersion}`,
      '',
      'Input pinning:',
      ...this.describeRungs(request.inputPinning),
      '',
      this.describeDrift(request.drift),
    ].join('\n');
    return {
      text,
      trailers: [
        { key: generatorTrailerKey, value: generatorVersion },
        { key: specHashTrailerKey, value: candidate.specMd5 },
        { key: configHashTrailerKey, value: candidate.configMd5 },
      ],
    };
  }

  /**
   * Writes the rung trace, one line per rung.
   *
   * @param inputPinning - the ladder's result.
   * @returns the lines, rung order.
   */
  private describeRungs(inputPinning: IAdoptionInputPinning): readonly string[] {
    return inputPinning.rungs.map(
      ({ rung, outcome, detail }) => `- Rung ${String(rung)} (${outcome}): ${detail}`,
    );
  }

  /**
   * Writes the drift summary: changed paths by class, accepted surface changes and parity differences.
   *
   * @param drift - the classified drift.
   * @returns one line.
   */
  private describeDrift(drift: IAdoptionDrift): string {
    const counts = driftSummaryOrder.map((driftClass) => {
      const count = drift.paths.filter((entry) => entry.driftClass === driftClass).length;
      return `${String(count)} ${driftClassLabels[driftClass]}`;
    });
    return (
      `Drift: ${String(drift.paths.length)} changed paths (${counts.join(', ')}); ` +
      `${String(drift.acceptedChanges.length)} accepted surface changes; ` +
      `${String(drift.parityDifferences.length)} parity differences.`
    );
  }
}
