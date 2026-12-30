import * as openid from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IOpenIdConnectRule } from '../interfaces/i-open-id-connect-rule.js';
import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import type { IProviderSignInMethod } from '../ports/provider-sign-in-method.port.js';
import { limitAnswerSize } from './limit-answer-size.function.js';
import { toSignInRefusal } from './sign-in-refusal.function.js';

/** How long one call to the provider may take. A request of ours makes three at most, and has 20 seconds. */
const callTimeoutSeconds = 5;

/**
 * Sends the app's secret in the form that the provider names. The standard's own default is the header, which is what a
 * provider takes that names nothing.
 *
 * @param clientSecret - the secret.
 * @returns how the library proves the app to the provider.
 */
function authenticateClient(clientSecret: string): openid.ClientAuth {
  const [inBody, inHeader] = [
    openid.ClientSecretPost(clientSecret),
    openid.ClientSecretBasic(clientSecret),
  ];
  return (server, client, body, headers) => {
    const isBodyTaken =
      server.token_endpoint_auth_methods_supported?.includes('client_secret_post') === true;
    return (isBodyTaken ? inBody : inHeader)(server, client, body, headers);
  };
}

/**
 * Signs in with an OpenID Connect provider (F50, design part 2 §9.2): the code flow with PKCE, a state and a nonce.
 *
 * @remarks
 * Every check of the protocol is `openid-client`'s; a rule says who may come in. It asks the provider for its addresses
 * and keys at every sign-in and keeps nothing, so a provider that is down stops new sign-ins only: neither the server's
 * start nor an open session needs it.
 *
 * The times in a token are checked against the machine's own clock, because the library reads no other.
 */
export class OpenIdConnectSignInMethod implements IProviderSignInMethod {
  readonly name: string;

  readonly issuer: string;

  private readonly fetchFromProvider: openid.CustomFetch;

  /**
   * @param rule - which provider, and who may come in.
   * @param clientId - the id of the app made at the provider.
   * @param clientSecret - the secret of that app.
   * @param fetchFromProvider - makes the calls to the provider: the platform's `fetch`, or a test's.
   */
  constructor(
    private readonly rule: IOpenIdConnectRule,
    private readonly clientId: string,
    private readonly clientSecret: string,
    fetchFromProvider: openid.CustomFetch,
  ) {
    this.fetchFromProvider = limitAnswerSize(fetchFromProvider);
    this.name = rule.methodName;
    this.issuer = rule.issuer;
  }

  /** @inheritdoc */
  async start(attempt: ISignInAttempt): Promise<string> {
    const provider = await this.discoverProvider();
    try {
      return openid.buildAuthorizationUrl(provider, {
        ...this.rule.hints,
        scope: this.rule.scope,
        redirect_uri: attempt.returnAddress,
        state: attempt.token,
        nonce: attempt.nonce,
        code_challenge: await openid.calculatePKCECodeChallenge(attempt.codeVerifier),
        code_challenge_method: 'S256',
      }).href;
    } catch (error) {
      throw toSignInRefusal(error);
    }
  }

  /** @inheritdoc */
  async finish(attempt: ISignInAttempt, answerAddress: string): Promise<ISignInIdentity> {
    const provider = await this.discoverProvider();
    return this.rule.resolveIdentity(await this.exchangeCode(provider, attempt, answerAddress));
  }

  /** @returns the checked claims of the ID token that the provider gives for the code of an answer. */
  private async exchangeCode(
    provider: openid.Configuration,
    attempt: ISignInAttempt,
    answerAddress: string,
  ): Promise<openid.IDToken> {
    // Behind a proxy the address of the request is not the public one, and its host is the caller's text. Only the query
    // is the provider's.
    const answer = new URL(attempt.returnAddress);
    answer.search = new URL(answerAddress).search;
    try {
      const tokens = await openid.authorizationCodeGrant(provider, answer, {
        // A nonce that is expected also makes the library insist on an ID token.
        expectedState: attempt.token,
        expectedNonce: attempt.nonce,
        pkceCodeVerifier: attempt.codeVerifier,
      });
      const claims = tokens.claims();
      if (claims !== undefined) return claims;
    } catch (error) {
      throw toSignInRefusal(error);
    }
    throw new SignInRefusedException(SignInRefusal.answerNotGenuine);
  }

  /** Asks the provider for its addresses, and makes sure that it is the one of the rule. */
  private async discoverProvider(): Promise<openid.Configuration> {
    const issuer = new URL(this.rule.issuer);
    try {
      const provider = await openid.discovery(
        issuer,
        this.clientId,
        undefined,
        authenticateClient(this.clientSecret),
        {
          [openid.customFetch]: this.fetchFromProvider,
          timeout: callTimeoutSeconds,
          // Without this the library trusts the connection and does not check the signature of the ID token.
          execute: [
            openid.enableNonRepudiationChecks,
            ...(issuer.protocol === 'http:' ? [openid.allowInsecureRequests] : []),
          ],
        },
      );
      // The library makes an exception for Microsoft: there it takes another issuer, and any tenant's token with it.
      if (new URL(provider.serverMetadata().issuer).href === issuer.href) return provider;
    } catch (error) {
      if (!isOtherIssuer(error)) throw toSignInRefusal(error);
    }
    throw new SignInMethodInvalidException(
      this.rule.issuerSetting,
      'leads to a provider that calls itself something else. Write the issuer address exactly as the provider gives it.',
    );
  }
}

/** Whether the library refused the provider's own description because it names another issuer. */
function isOtherIssuer(error: unknown): boolean {
  return (
    error instanceof openid.ClientError && error.code === 'OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED'
  );
}
