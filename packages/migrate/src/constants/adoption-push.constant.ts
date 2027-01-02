/**
 * A push target on a forge: a URL with a scheme (`https://`, `ssh://`) or git's scp-like
 * `user@host:path`, whose last two path segments are the owner and the repository. A local path
 * (absolute, or a Windows drive path, which has no `@`) does not match.
 */
export const forgeUrlPattern =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+|[^/@\s]+@[^/:\s]+:)(?:.*\/)?([^/]+)\/([^/]+?)(?:\.git)?\/?$/iu;

/**
 * How many characters the accepted differences may take in the adoption PR's body. GitHub refuses a
 * body above 65,536 characters; the rest is for the kinds' meanings and the opening paragraph.
 */
export const reviewRequestItemsMaxLength = 60_000;
