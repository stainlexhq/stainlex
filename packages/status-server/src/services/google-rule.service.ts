import type { IGoogleSignInConfig } from '@stainlex/status';
import type { IDToken } from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IOpenIdConnectRule } from '../interfaces/i-open-id-connect-rule.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { readDisplayName, readVerifiedEmail, requireSubject } from './id-token-claims.function.js';

/** A domain's name, such as `example.com`. */
const domainPattern = /^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/;

/**
 * Lets in the people of one Google Workspace domain (F50, design part 2 §9.2).
 *
 * @remarks
 * Google says to check the `hd` claim of the signed token. Neither the `hd` parameter of the request, which the browser
 * can change, nor the domain of the email address proves anything: anyone can make a Google account with an address of a
 * company's domain.
 */
export class GoogleRuleService implements IOpenIdConnectRule {
  readonly methodName = 'google';

  readonly issuerSetting = 'signIn.google';

  readonly issuer = 'https://accounts.google.com';

  readonly scope = 'openid email profile';

  /** Google then offers the accounts of the domain, and not a private one that would be refused. */
  readonly hints: Readonly<Record<string, string>>;

  private readonly domain: string;

  /**
   * @param config - `signIn.google` of `status.yml`.
   * @throws {SignInMethodInvalidException} when the domain is not the name of one.
   */
  constructor(config: IGoogleSignInConfig) {
    this.domain = config.domain.toLowerCase();
    if (!domainPattern.test(this.domain)) {
      throw new SignInMethodInvalidException(
        'signIn.google.domain',
        'is not a domain. Write the one Workspace domain whose people may sign in, such as example.com.',
      );
    }
    this.hints = { hd: this.domain };
  }

  /** @inheritdoc */
  resolveIdentity(claims: IDToken): ISignInIdentity {
    if (claims.hd !== this.domain) {
      throw new SignInRefusedException(SignInRefusal.notAllowed);
    }
    return {
      issuer: claims.iss,
      subject: requireSubject(claims, 'sub'),
      name: readDisplayName(claims),
      email: readVerifiedEmail(claims),
    };
  }
}
