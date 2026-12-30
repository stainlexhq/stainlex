import type { IGithubSignInConfig } from './i-github-sign-in-config.js';
import type { IGoogleSignInConfig } from './i-google-sign-in-config.js';
import type { IMicrosoftSignInConfig } from './i-microsoft-sign-in-config.js';
import type { IOpenIdConnectSignInConfig } from './i-open-id-connect-sign-in-config.js';

/** The `signIn` part of `status.yml`: any mix of methods (F50, design part 2 §9.2). */
export interface IStatusSignInConfig {
  /** One Google Workspace domain. */
  google?: IGoogleSignInConfig;
  /** One GitHub organisation, or one team in it. */
  github?: IGithubSignInConfig;
  /** One Microsoft tenant. */
  microsoft?: IMicrosoftSignInConfig;
  /** Okta, or any other OpenID Connect provider. */
  oidc?: IOpenIdConnectSignInConfig;
  /** Whether people an owner has added can sign in with a link sent to their mailbox. */
  emailLink?: boolean;
}
