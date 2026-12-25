import type { IOutputFile } from '@stainlex/writer-kit';

import { RevisionNotFoundException } from '../exceptions/revision-not-found.exception.js';
import type { GitRepositoryService } from './git-repository.service.js';

/**
 * Finds which scaffold files the user's branch already has (M20 task 1552). Under `--integrate` a
 * target is built into an empty scratch directory, so its scaffold rules can only be decided here.
 */
export class UserScaffoldService {
  /**
   * @param git - reads the branch.
   */
  constructor(private readonly git: GitRepositoryService) {}

  /**
   * Lists the scaffold files that are on the user's branch, under their own path or an equivalent's.
   *
   * @param repositoryPath - the clone's working directory.
   * @param branches - the user's branch and its fallbacks, by name; the first that exists is read.
   * @param scaffoldFiles - the scaffold files, each with its rule.
   * @returns their paths, in the given order; none when no branch exists yet.
   */
  async listUserPaths(
    repositoryPath: string,
    branches: readonly string[],
    scaffoldFiles: readonly IOutputFile[],
  ): Promise<readonly string[]> {
    const userPaths = new Set(await this.listBranchFiles(repositoryPath, branches));
    return scaffoldFiles
      .filter(({ path, scaffold }) =>
        [path, ...(scaffold?.presentWhenAnyOf ?? [])].some((candidate) => userPaths.has(candidate)),
      )
      .map(({ path }) => path);
  }

  private async listBranchFiles(
    repositoryPath: string,
    branches: readonly string[],
  ): Promise<readonly string[]> {
    for (const branch of branches) {
      try {
        return await this.git.pathHistory.listFilesAt(repositoryPath, `refs/heads/${branch}`);
      } catch (error) {
        if (!(error instanceof RevisionNotFoundException)) {
          throw error;
        }
      }
    }
    return [];
  }
}
