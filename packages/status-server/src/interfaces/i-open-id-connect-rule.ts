import type { IDToken } from 'openid-client';

import type { ISignInIdentity } from './i-sign-in-identity.js';

/**
 * What sets one OpenID Connect provider apart from another (F50, design part 2 §9.2): whom it vouches for, and who of
 * them may come in.
 */
export interface IOpenIdConnectRule {
  /** The method's name in the routes and in `session.method`, such as `google`. */
  readonly methodName: string;
  /** The setting of `status.yml` that names the issuer, for a message about it. */
  readonly issuerSetting: string;
  /** The provider's issuer address. Nobody else's answer is taken. */
  readonly issuer: string;
  /** What to ask the provider for: `openid` and as little else as the rule needs. */
  readonly scope: string;
  /** Hints for the provider's own page. They decide nothing, because the browser can change them. */
  readonly hints: Readonly<Record<string, string>>;

  /**
   * Decides who came back, and whether they may.
   *
   * @param claims - the claims of the ID token, its signature, issuer, audience, times and nonce already checked.
   * @returns the person.
   * @throws {SignInRefusedException} when the rule does not let them in.
   */
  resolveIdentity(claims: IDToken): ISignInIdentity;
}
