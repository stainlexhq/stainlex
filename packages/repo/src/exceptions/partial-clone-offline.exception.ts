import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an offline run reads git objects a partial clone (`git clone --filter`) never downloaded, which git
 * would otherwise fetch from the remote without a word (M11 lane C, finding I-1).
 *
 * @remarks
 * Its own class, not a `GitCommandFailedException`: some callers read that one as "the repository has no such file",
 * which would turn an object that is merely not here into a wrong answer.
 */
export class PartialCloneOfflineException extends DomainException {
  readonly code = 'partialCloneOffline';

  readonly exitCode = 1;

  /**
   * @param repositoryPath - the partial clone.
   */
  constructor(repositoryPath: string) {
    super(
      `${repositoryPath} is a partial clone, and this run, which uses no network, needs objects it never downloaded. Run "git fetch --refetch --no-filter" there once, then try again.`,
      [repositoryPath],
    );
  }
}
