import { generatedBranch, type GitRepositoryService, type MergeChainService } from '@stainlex/repo';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';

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
   * @param git - writes a branch's tree out of the object store.
   * @param mergeChain - lists the generated commits a branch does not carry yet.
   */
  constructor(
    private readonly git: Pick<GitRepositoryService, 'archiveRevision'>,
    private readonly mergeChain: Pick<MergeChainService, 'listQueue'>,
  ) {}

  /**
   * Finds the folder a dependency's dependents are checked against, and fills it when it is the repository's.
   *
   * @param clone - the dependency, already committed by this run.
   * @returns the folder: a copy of its integrated branch's tree beside its scratch folder, or the scratch folder.
   * @throws GitCommandFailedException when git cannot run.
   */
  async resolveCheckedTree({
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
