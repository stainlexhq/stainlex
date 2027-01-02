import { FailOnThreshold, stripUrlCredentials } from '@stainlex/diagnostics';
import {
  generatedBranch,
  generatedConflictBranch,
  integratedConflictBranch,
  type IReviewRequest,
  productionRemote,
} from '@stainlex/repo';

import { adoptionCommitSubject } from '../constants/adoption-integration.constant.js';
import {
  forgeUrlPattern,
  reviewRequestItemsMaxLength,
} from '../constants/adoption-push.constant.js';
import { adoptionReviewBranch } from '../constants/adoption-rollback.constant.js';
import { AdoptionPushBranchMovedException } from '../exceptions/adoption-push-branch-moved.exception.js';
import { AdoptionPushRefusedException } from '../exceptions/adoption-push-refused.exception.js';
import { AdoptionPushRemoteMissingException } from '../exceptions/adoption-push-remote-missing.exception.js';
import { AdoptionPushTargetMismatchException } from '../exceptions/adoption-push-target-mismatch.exception.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';
import type { IAdoptionIntegration } from '../interfaces/i-adoption-integration.js';
import type { IAdoptionPush } from '../interfaces/i-adoption-push.js';
import type { IAdoptionPushParts } from '../interfaces/i-adoption-push-parts.js';
import type { IAdoptionPushRequest } from '../interfaces/i-adoption-push-request.js';
import { groupAcceptedChanges, renderAcceptedGroups } from './accepted-drift-text.js';

/**
 * Publishes an adoption from the scratch clone: `stainlex adopt --push`, M7 design §3.3 step 9 and
 * appendix §C.
 *
 * @remarks
 * - **Refused first.** While the run holds an unsuppressed Error or Fatal, nothing runs: no git
 *   command, no forge call (`adoptionPushRefused`, exit `1`).
 * - **Where it pushes.** The scratch clone has no remote, so nothing in it can push back by
 *   accident (M7 design §3.3, decision 2). `--push` pushes from it to where `git push origin` in
 *   the adopted repository would push: `git remote get-url --push origin`, so a `pushurl` (even a
 *   `no_push` guard) and `pushInsteadOf` are honoured, and a local relative path is resolved
 *   against that repository. It adds no remote to the clone (stainlex's own choice, UNCONFIRMED).
 * - **What it pushes.** G1 to `generated` as a fast-forward of G0, never as a PR, which would merge
 *   it and break "G1 is a child of G0"; N1 to `stainlex/adopt`. The integrated branch is never
 *   pushed: N1 reaches it only through the PR, reviewed by a human (P5). Before anything is pushed,
 *   the clone's `generated` must be at G1, its `stainlex/adopt` absent or at N1, and the remote's
 *   `stainlex/adopt` absent or at N1; any other tip is refused (`adoptionPushBranchMoved`, exit
 *   `2`), so the push carries exactly G1 and N1. Both go in one `--atomic` push, so
 *   the remote takes both or neither, and every refspec is `refs/heads/<b>:refs/heads/<b>`: there
 *   is never a `--force`, `--force-with-lease` or `+` refspec. A remote `generated` past G0 refuses
 *   the fast-forward, and nothing lands.
 * - **The PR.** One PR from `stainlex/adopt` into the integrated branch, found again rather than
 *   reopened on a second call. Its head is N1, which is what the rollback after `--push`
 *   recognises as this adoption's PR. Its title is G1's subject; its body is stainlex's own
 *   wording (UNCONFIRMED), and lists each accepted difference of the public surface by kind.
 * - **On a conflict** there is no N1: `generated` and M6's two conflict branches are pushed in the
 *   same atomic push, and the caller then opens the one review with
 *   `AdoptionIntegrationService.requestConflictReview`, as task 622 split it.
 */
export class AdoptionPushService {
  /**
   * @param parts - git, the branches, the forge's review requests and the fail-on policy.
   */
  constructor(private readonly parts: IAdoptionPushParts) {}

  /**
   * Pushes G1 and N1 (or the conflict branches) and opens the adoption PR.
   *
   * @param request - the scratch clone, the integrated branch, step 5's commits and the run's
   *   unsuppressed diagnostics.
   * @returns the push target, the branches pushed, and the PR (`null` on a conflict).
   * @throws AdoptionPushRefusedException when an Error or Fatal remains; nothing ran.
   * @throws AdoptionPushRemoteMissingException when the adopted repository has no `origin`.
   * @throws AdoptionPushTargetMismatchException when the push target names a forge repository
   *   other than `forgeRepository`; nothing is pushed.
   * @throws AdoptionPushBranchMovedException when the clone's `generated` is not at G1, or a
   *   `stainlex/adopt` in the clone or on the remote is not at N1; nothing is pushed.
   * @throws PushRejectedException when the remote refuses the fast-forward; neither branch lands.
   * @throws ForgeRequestFailedException when the forge refuses after the push. A second call with
   *   the same clone and request pushes nothing new and opens the PR.
   */
  async push(request: IAdoptionPushRequest): Promise<IAdoptionPush> {
    this.assertNoError(request);
    const { workspace, integration } = request;
    const { clonePath } = workspace;
    const remoteUrl = await this.resolvePushTarget(workspace.sourcePath);
    this.assertForgeRepository(remoteUrl, request.forgeRepository);
    await this.assertLocalTip(clonePath, generatedBranch, integration.adoptedGenerated);
    const { adoptedIntegrated } = integration;
    if (adoptedIntegrated !== null) {
      await this.prepareReviewBranch(clonePath, remoteUrl, adoptedIntegrated);
    }
    const pushedBranches =
      adoptedIntegrated === null
        ? [generatedBranch, integratedConflictBranch, generatedConflictBranch]
        : [generatedBranch, adoptionReviewBranch];
    await this.parts.gitRepositoryService.pushFastForward(clonePath, remoteUrl, pushedBranches, {
      isAtomic: true,
    });
    const reviewRequest =
      adoptedIntegrated === null
        ? null
        : await this.findOrOpenReviewRequest(request, adoptedIntegrated);
    return { remoteUrl: stripUrlCredentials(remoteUrl), pushedBranches, reviewRequest };
  }

  /**
   * Refuses a run that still holds an unsuppressed Error or Fatal.
   *
   * @param request - the run's unsuppressed diagnostics.
   * @throws AdoptionPushRefusedException naming their codes.
   */
  private assertNoError(request: IAdoptionPushRequest): void {
    const { failOnPolicyService } = this.parts;
    const failing = request.diagnostics.filter((diagnostic) =>
      failOnPolicyService.isFailing([diagnostic], FailOnThreshold.error),
    );
    if (failing.length > 0) {
      throw new AdoptionPushRefusedException(failing.map((diagnostic) => diagnostic.code));
    }
  }

  /**
   * Reads where `git push origin` in the adopted repository would push.
   *
   * @param sourcePath - the adopted repository.
   * @returns the push target, a relative local path made absolute.
   * @throws AdoptionPushRemoteMissingException when there is no `origin`.
   */
  private async resolvePushTarget(sourcePath: string): Promise<string> {
    const target = await this.parts.gitBranchService.readPushTarget(sourcePath, productionRemote);
    if (target === null) {
      throw new AdoptionPushRemoteMissingException(sourcePath, productionRemote);
    }
    return target;
  }

  /**
   * Refuses a push target that names another forge repository than the one the PR is opened on.
   * The repository is the URL's last two path segments: `https://<host>/<owner>/<repo>[.git]`,
   * `ssh://�/<owner>/<repo>[.git]` or `git@<host>:<owner>/<repo>[.git]`.
   *
   * @param pushTarget - where `git push origin` would push.
   * @param forgeRepository - the PR's `owner/repo`, or `null` to compare nothing.
   * @throws AdoptionPushTargetMismatchException when they differ, ignoring case.
   */
  private assertForgeRepository(pushTarget: string, forgeRepository: string | null): void {
    const match = forgeUrlPattern.exec(pushTarget);
    if (forgeRepository === null || match === null) {
      return;
    }
    const pushRepository = `${match[1] ?? ''}/${match[2] ?? ''}`;
    if (pushRepository.toLowerCase() !== forgeRepository.toLowerCase()) {
      throw new AdoptionPushTargetMismatchException(pushTarget, pushRepository, forgeRepository);
    }
  }

  /**
   * Refuses a local branch of the scratch clone that is not where step 5 left it.
   *
   * @param clonePath - the scratch clone.
   * @param branch - the branch, by name.
   * @param expectedTip - the commit it must be at.
   * @throws AdoptionPushBranchMovedException when it is anywhere else, or absent.
   */
  private async assertLocalTip(
    clonePath: string,
    branch: string,
    expectedTip: string,
  ): Promise<void> {
    const tip = await this.parts.gitBranchService.findTip(clonePath, `refs/heads/${branch}`);
    if (tip !== expectedTip) {
      throw new AdoptionPushBranchMovedException(
        `'${branch}' in the scratch clone ${clonePath}`,
        tip ?? 'no commit (the branch is missing)',
        expectedTip,
      );
    }
  }

  /**
   * Checks `stainlex/adopt` in the clone and on the remote, each absent or at N1, then creates the
   * local one at N1 when it is absent.
   *
   * @param clonePath - the scratch clone.
   * @param remoteUrl - the push target.
   * @param adoptedIntegrated - N1.
   * @throws AdoptionPushBranchMovedException when either is at another commit; nothing moves.
   */
  private async prepareReviewBranch(
    clonePath: string,
    remoteUrl: string,
    adoptedIntegrated: string,
  ): Promise<void> {
    const { gitBranchService } = this.parts;
    const [localTip, remoteTip] = await Promise.all([
      gitBranchService.findTip(clonePath, `refs/heads/${adoptionReviewBranch}`),
      gitBranchService.readRemoteTip(clonePath, remoteUrl, adoptionReviewBranch),
    ]);
    if (localTip !== null && localTip !== adoptedIntegrated) {
      throw new AdoptionPushBranchMovedException(
        `'${adoptionReviewBranch}' in the scratch clone ${clonePath}`,
        localTip,
        adoptedIntegrated,
      );
    }
    if (remoteTip !== null && remoteTip !== adoptedIntegrated) {
      throw new AdoptionPushBranchMovedException(
        `'${adoptionReviewBranch}' on ${remoteUrl}`,
        remoteTip,
        adoptedIntegrated,
      );
    }
    if (localTip === null) {
      await gitBranchService.updateBranches(clonePath, [
        { branch: adoptionReviewBranch, expectedTip: null, target: adoptedIntegrated },
      ]);
    }
  }

  /**
   * Finds the open adoption PR, or opens it.
   *
   * @param request - the integrated branch and step 5's commits.
   * @param adoptedIntegrated - N1, the PR's head.
   * @returns the PR as the forge holds it.
   */
  private async findOrOpenReviewRequest(
    request: IAdoptionPushRequest,
    adoptedIntegrated: string,
  ): Promise<IReviewRequest> {
    const { integratedBranch, integration } = request;
    const { reviewRequestHost } = this.parts;
    const existing = await reviewRequestHost.findReviewRequest(
      adoptionReviewBranch,
      integratedBranch,
    );
    return (
      existing ??
      reviewRequestHost.openReviewRequest({
        head: adoptionReviewBranch,
        base: integratedBranch,
        title: adoptionCommitSubject,
        body: [
          this.describeReviewRequest(integratedBranch, integration, adoptedIntegrated),
          ...this.describeAcceptedChanges(request.acceptedChanges),
        ].join('\n\n'),
      })
    );
  }

  /**
   * Words the adoption PR's body (stainlex's own wording, UNCONFIRMED).
   *
   * @param integratedBranch - the PR's base.
   * @param integration - G0 and G1.
   * @param adoptedIntegrated - N1.
   * @returns the body.
   */
  private describeReviewRequest(
    integratedBranch: string,
    integration: IAdoptionIntegration,
    adoptedIntegrated: string,
  ): string {
    return (
      `Adopts the stainlex generator. '${generatedBranch}' now carries ` +
      `${integration.adoptedGenerated}, a fast-forward over the last Stainless commit ` +
      `${integration.baseGenerated}. This PR brings the same generator drift onto ` +
      `'${integratedBranch}' as ${adoptedIntegrated}, and custom code is unchanged ` +
      `(repo adoption §4 step 6).`
    );
  }

  /**
   * Lists the accepted differences of the public surface for the PR's reader, by kind, the kinds that
   * can break code first.
   *
   * @param acceptedChanges - the differences.
   * @returns a heading and the list; nothing when there is none.
   */
  private describeAcceptedChanges(
    acceptedChanges: readonly IAcceptedSurfaceChange[],
  ): readonly string[] {
    return acceptedChanges.length === 0
      ? []
      : [
          '## Accepted differences',
          renderAcceptedGroups(groupAcceptedChanges(acceptedChanges), reviewRequestItemsMaxLength),
        ];
  }
}
