import type { IKeptScaffold, IOutputFile } from '@stainlex/writer-kit';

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
   * Finds the scaffold files that are on the user's branch, under their own path or an equivalent's.
   *
   * @param repositoryPath - the clone's working directory.
   * @param branches - the user's branch and its fallbacks, by name; the first that exists is read.
   * @param scaffoldFiles - the scaffold files, each with its rule.
   * @returns those files with the user's text, in the given order; none when no branch exists yet.
   */
  async findKept(
    repositoryPath: string,
    branches: readonly string[],
    scaffoldFiles: readonly IOutputFile[],
  ): Promise<readonly IKeptScaffold[]> {
    for (const branch of branches) {
      const revision = `refs/heads/${branch}`;
      const userPaths = await this.listFiles(repositoryPath, revision);
      if (userPaths !== null) {
        const keptFiles = scaffoldFiles.filter(({ path, scaffold }) =>
          [path, ...(scaffold?.presentWhenAnyOf ?? [])].some((candidate) =>
            userPaths.includes(candidate),
          ),
        );
        return Promise.all(
          keptFiles.map(async (file) => ({
            file,
            text: await this.git.history.readFileAt(repositoryPath, revision, file.path),
            isDeletedByUser: false,
          })),
        );
      }
    }
    return [];
  }

  /** Lists a branch's files; `null` when there is no such branch. */
  private async listFiles(
    repositoryPath: string,
    revision: string,
  ): Promise<readonly string[] | null> {
    try {
      return await this.git.pathHistory.listFilesAt(repositoryPath, revision);
    } catch (error) {
      if (error instanceof RevisionNotFoundException) {
        return null;
      }
      throw error;
    }
  }
}
