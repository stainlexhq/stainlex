import {
  codegenBranchPrefix,
  integratedBranchPrefix,
} from '../constants/config-branch.constant.js';
import { productionRemote } from '../constants/generated-commit.constant.js';
import { ConfigBranchRefusedException } from '../exceptions/config-branch-refused.exception.js';
import type { IConfigBranchRequest } from '../interfaces/i-config-branch-request.js';
import type { IIntegrationChainParts } from '../interfaces/i-integration-chain-parts.js';

/**
 * Carries a config branch's three branches from the clone that built them to another one through
 * `origin`, so a `merge` on a fresh CI runner finds what an earlier `build` made (F37, F40).
 *
 * @remarks
 * A build pushes only when its caller asks for it: D123's "a config branch build pushes nothing"
 * stays the default. What is pushed, and what is refused, are stainlex's own choices, UNCONFIRMED
 * against Stainless:
 * - `codegen/<B>`, `integrated/<B>` and `<B>` go in one atomic push, fast-forward only. `merge` reads
 *   the last two; without `codegen/<B>` the next build on a fresh runner would start that branch again
 *   and conflict with its own earlier commits on `integrated/<B>`.
 * - `<B>` belongs to humans, so it is pushed only where the build itself created or moved it.
 * - A `<B>` on `origin` with no `integrated/<B>` beside it is somebody else's branch and is refused, as
 *   are the release branch and `origin`'s default branch.
 * - Whether a branch is protected is the forge's to know: it rejects the push, and then, the push being
 *   atomic, none of the three lands.
 */
export class ConfigBranchPublicationService {
  /**
   * @param parts - git, the branches and the local copies of `origin`'s branches.
   */
  constructor(
    private readonly parts: Pick<
      IIntegrationChainParts,
      'git' | 'branches' | 'generatedBranchService'
    >,
  ) {}

  /**
   * Refuses, before anything is built, a config branch whose push could reach somebody else's branch.
   *
   * @param request - the clone and the config branch.
   * @param releaseBranch - the branch the SDK's release pull request merges into.
   * @throws ConfigBranchRefusedException when `<B>` is the release branch or `origin`'s default branch,
   *   or `origin` has a `<B>` no build pushed.
   * @throws GitCommandFailedException when `origin` cannot be read.
   */
  async assertPushable(request: IConfigBranchRequest, releaseBranch: string): Promise<void> {
    const { repositoryPath, configBranch } = request;
    const { branches } = this.parts;
    const refuse = (reason: string): ConfigBranchRefusedException =>
      new ConfigBranchRefusedException(repositoryPath, configBranch, reason);
    if (configBranch === releaseBranch) {
      throw refuse('it is the release branch, which only a release pull request may move');
    }
    const defaultBranch = await branches.readRemoteDefaultBranch(repositoryPath, productionRemote);
    if (configBranch === defaultBranch) {
      throw refuse(`it is the default branch of '${productionRemote}', which a build never pushes`);
    }
    const integratedBranch = `${integratedBranchPrefix}${configBranch}`;
    const remoteTip = (branch: string): Promise<string | null> =>
      branches.readRemoteTip(repositoryPath, productionRemote, branch);
    if ((await remoteTip(configBranch)) !== null && (await remoteTip(integratedBranch)) === null) {
      throw refuse(
        `'${productionRemote}' already has a branch of that name and no '${integratedBranch}', so no ` +
          'build pushed it; choose another name',
      );
    }
  }

  /**
   * Pushes the three branches after a build integrated them.
   *
   * @param request - the clone and the config branch.
   * @throws PushRejectedException when `origin` rejects every attempt: someone pushed to a branch
   *   meanwhile, or the forge protects it. Nothing has reached `origin` then.
   * @throws GitCommandFailedException when git cannot run.
   */
  async push(request: IConfigBranchRequest): Promise<void> {
    const { repositoryPath, configBranch } = request;
    const { git, branches } = this.parts;
    const integratedBranch = `${integratedBranchPrefix}${configBranch}`;
    const [configTip, integratedTip, trackedTip] = await Promise.all(
      [
        `refs/heads/${configBranch}`,
        `refs/heads/${integratedBranch}`,
        `refs/remotes/${productionRemote}/${configBranch}`,
      ].map((ref) => branches.findTip(repositoryPath, ref)),
    );
    const isMovedByBuild = configTip === integratedTip && configTip !== trackedTip;
    await git.pushFastForward(
      repositoryPath,
      productionRemote,
      [
        `${codegenBranchPrefix}${configBranch}`,
        integratedBranch,
        ...(isMovedByBuild ? [configBranch] : []),
      ],
      { isAtomic: true },
    );
  }

  /**
   * Makes the two branches a merge of `<B>` reads from `origin`'s copies where the clone has none, as
   * on a fresh runner. A branch neither has is left missing: the merge itself refuses it.
   *
   * @param repositoryPath - the clone's working directory.
   * @param configBranch - the config branch.
   * @throws GitCommandFailedException when git cannot run.
   */
  async ensureLocalBranches(repositoryPath: string, configBranch: string): Promise<void> {
    for (const branch of [configBranch, `${integratedBranchPrefix}${configBranch}`]) {
      await this.parts.generatedBranchService.ensureLocalBranch(
        repositoryPath,
        branch,
        productionRemote,
      );
    }
  }
}
