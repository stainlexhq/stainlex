import type { ITargetOutputPath } from '@stainlex/config';
import { generatedBranch, type GitRepositoryService, type MergeChainService } from '@stainlex/repo';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { DependencyOutputPathResolver } from '../interfaces/i-vetted-target.js';
import type { DependencyTargetService } from './dependency-target.service.js';

/**
 * Gives `build --integrate` the tree a dependent target is checked against (F30, F37; ruling R82): the Go SDK
 * as it is in the customer's repository, so custom CLI code may call a method they added to it by hand.
 *
 * @remarks
 * A dependency is integrated before its dependents, so its integrated branch then holds this run's output and
 * the custom code. When a conflict review still holds some of the generated commits back, that branch lacks methods the
 * new CLI calls; the CLI is then checked against this run's own output, without the custom code.
 */
export class DependencyTreeService {
  /**
   * @param dependencyTargetService - says what a target is built on.
   * @param git - writes a branch's tree out of the object store.
   * @param mergeChain - lists the generated commits a branch does not carry yet.
   */
  constructor(
    private readonly dependencyTargetService: DependencyTargetService,
    private readonly git: Pick<GitRepositoryService, 'archiveRevision'>,
    private readonly mergeChain: Pick<MergeChainService, 'listQueue'>,
  ) {}

  /**
   * Prepares the trees a target's check needs, one for each target it is built on.
   *
   * @param target - the target about to be checked.
   * @param clones - the run's clones, those of its dependencies already committed.
   * @returns what finds a dependency's tree for the check-only configs.
   * @throws GitCommandFailedException when git cannot run.
   */
  async createPathResolver(
    target: string,
    clones: readonly IIntegrationClone[],
  ): Promise<DependencyOutputPathResolver> {
    const { dependencyTargetService } = this;
    const dependencies = dependencyTargetService.listDependencies(target);
    const treePaths: ITargetOutputPath[] = await Promise.all(
      clones
        .filter((clone) => dependencies.includes(clone.target))
        .map(async (clone) => ({
          target: clone.target,
          outputPath: await this.resolveCheckedTree(clone),
        })),
    );
    return (dependency) =>
      dependencyTargetService.resolveDependencyOutputPath(target, dependency, treePaths);
  }

  /**
   * Finds the folder a dependency's dependents are checked against, and fills it when it is the repository's.
   *
   * @param clone - the dependency, already committed by this run.
   * @returns the folder: a copy of its integrated branch's tree beside its scratch folder, or the scratch folder.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async resolveCheckedTree({
    configBranch,
    integratedBranch,
    outputPath,
    scratchPath,
  }: IIntegrationClone): Promise<string> {
    const integrated = configBranch?.integratedBranch ?? integratedBranch;
    const { commits } = await this.mergeChain.listQueue(
      outputPath,
      integrated,
      configBranch?.codegenBranch ?? generatedBranch,
    );
    if (commits.length > 0) {
      return scratchPath;
    }
    const treePath = `${scratchPath}-integrated`;
    await this.git.archiveRevision(outputPath, `refs/heads/${integrated}`, treePath);
    return treePath;
  }
}
