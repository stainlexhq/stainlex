import type { ISignInProviderConfig } from './i-sign-in-provider-config.js';

/** `signIn.oidc` of `status.yml` (F50, design part 2 §9.2). */
export interface IOpenIdConnectSignInConfig extends ISignInProviderConfig {
  /** The provider's name, as the sign-in button says it. */
  name: string;
  /** The provider's issuer address. */
  issuer: string;
}
