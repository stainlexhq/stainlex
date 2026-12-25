import type { IScaffoldCommit, UserScaffoldService } from '@stainlex/repo';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { IOwnedTargetOutput } from '../interfaces/i-owned-target-output.js';

/**
 * Decides what a generated commit leaves to the user, for a target that owns only part of its
 * repository (M20 task 1552).
 */
export class ScaffoldCommitService {
  /**
   * @param userScaffoldService - finds the scaffold files the user's branch already has.
   */
  constructor(private readonly userScaffoldService: UserScaffoldService) {}

  /**
   * Resolves one target's scaffold against the user's branch. For a config branch that is
   * `integrated/<B>`, or its parent before the first integration.
   *
   * @param clone - the target's clone and its branches.
   * @param ownedOutput - what the build wrote, or `null` for an SDK target.
   * @returns the scaffold part of the generated commit's request; `null` for an SDK target.
   */
  async resolveScaffold(
    { outputPath, integratedBranch, configBranch }: IIntegrationClone,
    ownedOutput: IOwnedTargetOutput | null,
  ): Promise<IScaffoldCommit | null> {
    if (ownedOutput === null) {
      return null;
    }
    const { ownedPaths, scaffoldFiles } = ownedOutput;
    const branches = [
      ...(configBranch === null ? [] : [configBranch.integratedBranch]),
      integratedBranch,
    ];
    return {
      ownedPaths,
      scaffoldPaths: scaffoldFiles.map(({ path }) => path),
      userScaffoldPaths: await this.userScaffoldService.listUserPaths(
        outputPath,
        branches,
        scaffoldFiles,
      ),
    };
  }
}
