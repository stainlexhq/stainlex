import type { IMicrosoftSignInConfig } from '@stainlex/status';
import type { IDToken } from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IOpenIdConnectRule } from '../interfaces/i-open-id-connect-rule.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import { readDisplayName, requireSubject } from './id-token-claims.function.js';
import { isOneOrganisationTenant } from './microsoft-tenant.function.js';

/**
 * Lets in the people of one Microsoft tenant (F50, design part 2 §9.2 and §9.3).
 *
 * @remarks
 * Microsoft does not vouch for the `email` claim: the administrator of any tenant can write any address there. So it is
 * not asked for, not read and not kept, and a person is known by `tid`, which is part of the issuer, and `oid`.
 */
export class MicrosoftRuleService implements IOpenIdConnectRule {
  readonly methodName = 'microsoft';

  readonly issuerSetting = 'signIn.microsoft.tenantId';

  readonly issuer: string;

  /** `profile` brings `oid` and the name. Without `email`, no address is asked for. */
  readonly scope = 'openid profile';

  readonly hints: Readonly<Record<string, string>> = {};

  private readonly tenantId: string;

  /**
   * @param config - `signIn.microsoft` of `status.yml`.
   * @throws {SignInMethodInvalidException} for `common`, `organizations`, `consumers` and whatever else is not the id of
   *   one organisation's tenant.
   */
  constructor(config: IMicrosoftSignInConfig) {
    if (!isOneOrganisationTenant(config.tenantId)) {
      throw new SignInMethodInvalidException(
        'signIn.microsoft.tenantId',
        'does not name one organisation, so strangers could sign in. Write the tenant id of your own directory, 36 characters with dashes.',
      );
    }
    this.tenantId = config.tenantId.toLowerCase();
    this.issuer = `https://login.microsoftonline.com/${this.tenantId}/v2.0`;
  }

  /** @inheritdoc */
  resolveIdentity(claims: IDToken): ISignInIdentity {
    if (claims.tid !== this.tenantId) {
      throw new SignInRefusedException(SignInRefusal.notAllowed);
    }
    return {
      issuer: claims.iss,
      subject: requireSubject(claims, 'oid'),
      name: readDisplayName(claims),
      email: null,
    };
  }
}
