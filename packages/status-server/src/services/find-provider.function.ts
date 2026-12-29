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
