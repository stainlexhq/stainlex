/** The user and password of a URL's authority, up to its last `@`: a token alone, a pair, percent-encoded or not. */
const authorityCredentialsPattern = /(?<=:\/\/)[^\s/?#]*@/gu;

/**
 * A password that holds a raw `/`, `?` or `#`, which ends the authority early: what follows the colon is not a port, so
 * it runs to the last `@` before a space. An IPv6 host starts with `[` and is not a user name.
 */
const brokenCredentialsPattern = /(?<=:\/\/)[^\s/?#@:[]*:(?!\d*(?:[/?#\s'"),;]|$))\S*@/gu;

/** `user:password@host.tld` with its scheme left out, before a path or a port. */
const schemelessCredentialsPattern =
  /(?<![\w/:.%+-])[\w.%+-]+:[^\s/@:]+@(?=[\w-]+(?:\.[\w-]+)+[:/])/gu;

/**
 * Removes the user name and password from every URL in a text, so a token kept in a git remote, a registry or a `$ref`
 * never reaches a message, a report or a tool result.
 *
 * @param text - a message, a URL, or any output that may quote one.
 * @returns the text with each URL's credentials gone and the rest unchanged.
 * @remarks
 * - The whole user part goes, not only the password, because a token is often the user name
 *   (`https://<token>@host`).
 * - Applied where text is printed, never to a URL that is still to be used: `DomainException` applies it to every
 *   deliberate failure, `DiagnosticCollector` to every finding, and the reporters to an internal fault.
 * - A password that starts with digits and then a raw slash (`user:12/x@host`) reads as a port and is kept. Git reads it
 *   so too, and never sends it.
 */
export function stripUrlCredentials(text: string): string {
  return text
    .replace(authorityCredentialsPattern, '')
    .replace(brokenCredentialsPattern, '')
    .replace(schemelessCredentialsPattern, '');
}
