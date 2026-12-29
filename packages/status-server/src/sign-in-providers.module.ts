import {
  type ISignInProviderConfig,
  type IStatusSignInConfig,
  type LogLine,
  logLine,
} from '@stainlex/status';
import type { CustomFetch } from 'openid-client';

import { providerLogos } from './constants/provider-logos.constant.js';
import { SignInMethodInvalidException } from './exceptions/sign-in-method-invalid.exception.js';
import type { IOpenIdConnectRule } from './interfaces/i-open-id-connect-rule.js';
import type { ISignInProvider } from './interfaces/i-sign-in-provider.js';
import type { IProviderSignInMethod } from './ports/provider-sign-in-method.port.js';
import { GithubSignInMethod } from './services/github.sign-in-method.js';
import { GoogleRuleService } from './services/google-rule.service.js';
import { MicrosoftRuleService } from './services/microsoft-rule.service.js';
import { OpenIdConnectSignInMethod } from './services/openid-connect.sign-in-method.js';
import { OtherProviderRuleService } from './services/other-provider-rule.service.js';

/**
 * Builds the providers that `status.yml` switches on, in the order of their buttons (F50, design part 2 §9.2).
 *
 * @param config - `signIn` of `status.yml`.
 * @param fetchFromProvider - makes the calls to the providers.
 * @param reportFailure - told, in one line, of a provider that stays off because it would let strangers in.
 * @returns the providers. One that is set up wrongly is left out, and the others go on.
 */
export function createSignInProviders(
  { google, github, microsoft, oidc }: IStatusSignInConfig,
  fetchFromProvider: CustomFetch,
  reportFailure: (line: LogLine) => void,
): ISignInProvider[] {
  const build = <TConfig extends ISignInProviderConfig>(
    config: TConfig | undefined,
    { label, logo }: Pick<ISignInProvider, 'label' | 'logo'>,
    createMethod: (config: TConfig) => IProviderSignInMethod,
  ): ISignInProvider[] => {
    if (config === undefined) return [];
    try {
      return [{ method: createMethod(config), label, logo, newMembers: config.newMembers }];
    } catch (error) {
      if (!(error instanceof SignInMethodInvalidException)) throw error;
      reportFailure(logLine`Sign-in with ${label} is off: ${error.code}`);
      return [];
    }
  };
  const createOpenIdConnect = (
    rule: IOpenIdConnectRule,
    { clientId, clientSecret }: ISignInProviderConfig,
  ): OpenIdConnectSignInMethod =>
    new OpenIdConnectSignInMethod(rule, clientId, clientSecret, fetchFromProvider);
  const otherLabel = oidc?.name ?? '';
  const otherLogo = otherLabel.toLowerCase() === 'okta' ? providerLogos.okta : null;
  return [
    ...build(google, { label: 'Google', logo: providerLogos.google }, (config) =>
      createOpenIdConnect(new GoogleRuleService(config), config),
    ),
    ...build(
      github,
      { label: 'GitHub', logo: providerLogos.github },
      (config) => new GithubSignInMethod(config, fetchFromProvider),
    ),
    ...build(microsoft, { label: 'Microsoft', logo: providerLogos.microsoft }, (config) =>
      createOpenIdConnect(new MicrosoftRuleService(config), config),
    ),
    ...build(oidc, { label: otherLabel, logo: otherLogo }, (config) =>
      createOpenIdConnect(new OtherProviderRuleService(config), config),
    ),
  ];
}
