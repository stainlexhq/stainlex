import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { peopleWords } from '../constants/people-words.constant.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';

/** @returns an issuer address to compare with another. */
function withoutLastSlash(issuer: string): string {
  return issuer.replace(/\/$/, '');
}

/**
 * Finds the provider that an issuer address belongs to.
 *
 * @param providers - the providers that are on.
 * @param issuer - the issuer of a way to sign in.
 * @returns the provider; `undefined` when it is not on any more.
 * @remarks
 * `status.yml` may have a slash at the end where the provider has none, or the other way round.
 */
export function findProviderByIssuer(
  providers: readonly ISignInProvider[],
  issuer: string,
): ISignInProvider | undefined {
  return providers.find(
    ({ method }) => withoutLastSlash(method.issuer) === withoutLastSlash(issuer),
  );
}

/**
 * Names a way to sign in for the person who reads about it.
 *
 * @param providers - the providers that are on.
 * @param issuer - the issuer of the way, which for a link by email is no address.
 * @returns the name of its button; the host of a provider that is not on any more.
 */
export function nameIssuer(providers: readonly ISignInProvider[], issuer: string): string {
  return issuer === emailLinkRules.method
    ? peopleWords.own.emailLink
    : (findProviderByIssuer(providers, issuer)?.label ?? new URL(issuer).host);
}
