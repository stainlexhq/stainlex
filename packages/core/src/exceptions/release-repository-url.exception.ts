import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `release status` cannot turn the repository's `origin` remote into the web address the
 * changelog's compare link needs: there is no `origin`, or its URL is not a `host/owner/repo` address.
 *
 * @remarks
 * Exit `2`, invalid usage: the fix is the user's (`git remote add origin <url>`). Nothing is fetched.
 */
export class ReleaseRepositoryUrlException extends DomainException {
  readonly code = 'releaseRepositoryUrl';

  readonly exitCode = 2;

  /**
   * @param remoteUrl - the `origin` URL as configured, whose credentials the message leaves out, or `null` when the repository has no `origin`.
   */
  constructor(remoteUrl: string | null) {
    super(
      remoteUrl === null
        ? "The repository has no 'origin' remote, so the changelog's compare link has no address. Add one with git remote add origin <url>."
        : `The 'origin' remote '${remoteUrl}' is not a host/owner/repo address, so the changelog's compare link cannot be built.`,
    );
  }
}
