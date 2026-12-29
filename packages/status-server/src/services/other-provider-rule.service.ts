import type { IOpenIdConnectSignInConfig } from '@stainlex/status';
import type { IDToken } from 'openid-client';

import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import type { IOpenIdConnectRule } from '../interfaces/i-open-id-connect-rule.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { readDisplayName, readVerifiedEmail, requireSubject } from './id-token-claims.function.js';
import { isOneOrganisationTenant } from './microsoft-tenant.function.js';

const issuerSetting = 'signIn.oidc.issuer';

/** The hosts that only this machine can open: a try with a provider on it needs no HTTPS, as in all of `status.yml`. */
const thisMachineHosts: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Where Google's issuer is, which knows everybody with a Google account. */
const googleHost = 'accounts.google.com';

/** Where Microsoft's issuers are, in its public and its national clouds. */
const microsoftHosts: ReadonlySet<string> = new Set([
  'login.microsoftonline.com',
  'login.microsoft.com',
  'login.windows.net',
  'login.live.com',
  'sts.windows.net',
  'login.microsoftonline.us',
  'login.partner.microsoftonline.cn',
]);

/**
 * Lets in whoever Okta, or any other OpenID Connect provider, lets into the app (F50, design part 2 §9.2).
 *
 * @remarks
 * So the issuers that let in the whole world are refused here: Google's, and Microsoft's shared ones. A tenant of
 * Microsoft's is taken, for its national clouds, and its email address is never believed, as in `MicrosoftRuleService`.
 */
export class OtherProviderRuleService implements IOpenIdConnectRule {
  readonly methodName = 'oidc';

  readonly issuerSetting = issuerSetting;

  readonly issuer: string;

  readonly scope = 'openid email profile';

  readonly hints: Readonly<Record<string, string>> = {};

  private readonly isMicrosoft: boolean;

  /**
   * @param config - `signIn.oidc` of `status.yml`.
   * @throws {SignInMethodInvalidException} for an issuer that anybody can have an account with, or one without HTTPS
   *   that is not on this machine.
   */
  constructor(config: IOpenIdConnectSignInConfig) {
    const { protocol, hostname, pathname } = new URL(config.issuer);
    const host = hostname.replace(/\.$/, '');
    if (protocol !== 'https:' && !thisMachineHosts.has(hostname)) {
      throw new SignInMethodInvalidException(
        issuerSetting,
        'must begin with https://. Only an issuer on this machine may do without.',
      );
    }
    if (host === googleHost) {
      throw new SignInMethodInvalidException(
        issuerSetting,
        'is Google’s, so anyone with a Google account could sign in. Use signIn.google with your domain.',
      );
    }
    this.isMicrosoft = microsoftHosts.has(host);
    if (this.isMicrosoft && !isOneOrganisationTenant(pathname.split('/')[1] ?? '')) {
      throw new SignInMethodInvalidException(
        issuerSetting,
        'is one that Microsoft’s customers share, so strangers could sign in. Use signIn.microsoft with your tenant id.',
      );
    }
    this.issuer = config.issuer;
  }

  /** @inheritdoc */
  resolveIdentity(claims: IDToken): ISignInIdentity {
    return {
      issuer: claims.iss,
      subject: requireSubject(claims, 'sub'),
      name: readDisplayName(claims),
      email: this.isMicrosoft ? null : readVerifiedEmail(claims),
    };
  }
}
