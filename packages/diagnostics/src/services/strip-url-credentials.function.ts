/**
 * The user and password of a URL's authority, up to its last `@`: a token alone, a pair, percent-encoded or not. A
 * double quote ends it, so the next value of a JSON text is never read as part of a URL.
 */
const authorityCredentialsPattern = /(?<=:\/\/)[^\s/?#"<>]*@/gu;

/**
 * A password that holds a raw `/`, `?` or `#`, which ends the authority early. What follows the colon is not a port, so
 * the authority is malformed and everything to the last `@` goes. A template (`{host}:{port}`) and an IPv6 host are not
 * user names.
 */
const brokenCredentialsPattern =
  /(?<=:\/\/)[^\s/?#@:"{}<>$[]*:(?!\d*(?:[/?#\s'"),;]|$))[^\s"{}<>]{0,512}@/gu;

/**
 * The same with a password that starts like a port (`user:12/x@host`). Only a one-word host that is not `localhost` can be
 * a user name here, and only an `@` between two words can end a password, so `registry:4873/@scope/pkg` stays.
 */
const portLikeCredentialsPattern =
  /(?<=:\/\/)(?!localhost:)[^\s/?#@:."{}<>$[]+:\d+[/?#][^\s"{}<>]{0,512}(?<=[^\s/])@(?=[a-z])/giu;

/**
 * `user:password@host` with its scheme left out. The host is a name or an IPv4 address, so a version after the `@` is not
 * one, nor is an image digest; `npm:`, `mailto:` and the like are not user names.
 */
const schemelessCredentialsPattern =
  /(?<![\w/:.%+@-])(?!(?:npm|workspace|jsr|pkg|mailto|acct|sips?|xmpp):)[a-z_][\w.%+-]*:[^\s/@"'{}<>]{1,512}@(?=\d{1,3}(?:\.\d{1,3}){3}(?![\w.])|(?!\d+\.\d|sha\d+:)(?:[\w-]+\.){0,8}[a-z])/giu;

/**
 * Removes the user name and password from every URL in a text, so a token kept in a git remote, a registry or a `$ref`
 * never reaches a message, a report or a tool result.
 *
 * @param text - a message, a URL, or any output that may quote one.
 * @returns the text with each URL's credentials gone and the rest unchanged.
 * @remarks
 * - The whole user part goes, not only the password, because a token is often the user name
 *   (`https://<token>@host`). `git@host:path` holds no secret and stays.
 * - Hiding too much is the safer mistake where a text cannot be told from a URL with a password: `contact:dev@acme.example`
 *   loses its first part.
 * - Applied where text is printed, never to a URL that is still to be used: `DomainException` applies it to every
 *   deliberate failure, `DiagnosticCollector` to every finding, and the reporters to an internal fault.
 * - Each search is bounded, so the time is proportional to the text.
 */
export function stripUrlCredentials(text: string): string {
  return [
    authorityCredentialsPattern,
    brokenCredentialsPattern,
    portLikeCredentialsPattern,
    schemelessCredentialsPattern,
  ].reduce((stripped, pattern) => stripped.replace(pattern, ''), text);
}
