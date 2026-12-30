/**
 * One started sign-in, as the sign-in methods see it (F50, design part 2 §9.2): made before the person leaves for the
 * provider, kept in the `signInAttempt` table, and given back when they return.
 *
 * @remarks
 * Its three random values are secrets, so they come from a cryptographic source, never from `IRandom`.
 */
export interface ISignInAttempt {
  /** The one-time random value that ties the answer to this attempt: a provider's `state`, or an email link's token. */
  token: string;
  /** The secret half of PKCE, which only the exchange of the code shows. */
  codeVerifier: string;
  /** The random value a signed token must repeat. */
  nonce: string;
  /** Where the person comes back to, built from `adminUrl` and never from the request's `Host`. */
  returnAddress: string;
  /** The address the person typed, for the email link; `null` for every other method. */
  emailAddress: string | null;
}
