import {
  type ICasingModel,
  type IClientModel,
  type ISecuritySchemeModel,
  CredentialRole,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { isClientCredentialsScheme } from '../constants/client-credentials-scheme.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import type { ICredentialReference } from '../interfaces/i-credential-reference.js';
import type { IRedactedLogNames } from '../interfaces/i-redacted-log-names.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The characters a template literal reads as code: a backslash, a backtick and `${`. */
const templateSpecialPattern = /[\\`]|\$\{/g;

/**
 * Finds the client options a security scheme's credentials are read from, how the client's code
 * reads each one, and the keyword its `Authorization` header is sent with (F11).
 *
 * @remarks
 * Split out of `ClientAuthHeaderService` (protocol task 45), which would pass 300 counted lines
 * once it writes OAuth2 client credentials. `ClientAuthHeaderService` fills the auth slots, with
 * text from `OAuthClientCredentialsService` (CP2); this one only answers which option holds which
 * credential, and how it is sent.
 */
export class CredentialReferenceService {
  /**
   * @param typeScriptNamingService - cases the option names the credentials are read from.
   */
  constructor(private readonly typeScriptNamingService: TypeScriptNamingService) {}

  /**
   * Lists the credentials one scheme is made of: the username and password of basic, the client id
   * and secret of an OAuth2 scheme with a client-credentials token URL, else its value.
   *
   * @param client - the client model, whose options supply the credentials.
   * @param scheme - the scheme.
   * @param casing - the SDK model's casing.
   * @returns the credentials, in that order.
   */
  listCredentials(
    client: IClientModel,
    scheme: ISecuritySchemeModel,
    casing: ICasingModel,
  ): ICredentialReference[] {
    return this.listCredentialRoles(scheme).map((role) =>
      this.resolveCredential(client, scheme, role, casing),
    );
  }

  /**
   * Finds the option that supplies one role of a scheme's credentials, and how the client reads it.
   *
   * @param client - the client model, whose options supply the credentials.
   * @param scheme - the scheme.
   * @param role - the role.
   * @param casing - the SDK model's casing.
   * @returns the option's name on the client, the member that holds it and whether it is required.
   * @throws {UnwritableSdkModelException} when no option supplies the role, which the SDK model's
   *   `Security/InvalidSchemeRole` check rules out.
   */
  resolveCredential(
    client: IClientModel,
    scheme: ISecuritySchemeModel,
    role: CredentialRole,
    casing: ICasingModel,
  ): ICredentialReference {
    const option = client.options.find(
      (candidate) =>
        candidate.securitySchemeName === scheme.name && candidate.credentialRole === role,
    );
    if (option === undefined) {
      throw new UnwritableSdkModelException(
        typescriptTarget,
        `security scheme ${scheme.name}`,
        `no option supplies its ${role} credential`,
      );
    }
    const optionName = this.typeScriptNamingService.toOptionName(option, casing);
    return { optionName, reference: `this.${optionName}`, isRequired: option.isRequired };
  }

  /**
   * Resolves the keyword a scheme's `Authorization` header starts with: `x-stainless-auth`'s
   * `scheme_keyword`, else the default, escaped so a template literal reads it as text.
   *
   * @param scheme - the scheme.
   * @param defaultKeyword - `Bearer` or `Basic`.
   * @returns the keyword, escaped.
   */
  resolveKeyword(scheme: ISecuritySchemeModel, defaultKeyword: string): string {
    return (scheme.authKeyword ?? defaultKeyword).replace(templateSpecialPattern, '\\$&');
  }

  /**
   * Lists the header and query names whose values the client's log writes as `***`, besides the
   * runtime's fixed `authorization`, `cookie` and `set-cookie` (F18 contract 8, N5): each API-key
   * scheme's header, cookie or query name, in scheme order.
   *
   * @remarks
   * Bearer, basic and OAuth2 credentials travel in `Authorization`, which the fixed list covers. An
   * auth-bound option with a differing `send_*` transport is refused as `authBoundTransport`, and one
   * that repeats the scheme's own name is sent once, so the scheme names are the whole list (OD-32). A
   * cookie key is sent as a header named as its cookie (`toApiKeyHeaderName`, M5c task 509), which
   * the fixed `cookie` entry does not cover, so its name is listed too.
   *
   * @param client - the client model, whose schemes are read.
   * @returns the names, as the schemes write them.
   */
  listRedactedNames(client: IClientModel): IRedactedLogNames {
    return {
      headers: client.securitySchemes.flatMap((scheme) => this.toApiKeyHeaderName(scheme) ?? []),
      queries: client.securitySchemes
        .filter(
          ({ kind, apiKeyLocation }) =>
            kind === SecuritySchemeKind.apiKey && apiKeyLocation === ParameterLocation.query,
        )
        .flatMap(({ apiKeyName }) => apiKeyName ?? []),
    };
  }

  /**
   * Names the header an API-key scheme writes its credential to: the `name` of a key `in: header`,
   * or of a key `in: cookie`, whose cookie name the SDK sends as a request header with no prefix
   * (F11, M5c task 509). The one bannered, bot-authored source writes `cookieAuth` as
   * `buildHeaders([{ 'better-auth.session_token': this.sessionToken }])`
   * (`promptingcompany/sdk-typescript` `client.ts:375-380@37288de`, introduced by bot commit
   * `67eb1ec`); whether a `Cookie` header is also sent is UNCONFIRMED, so none is.
   *
   * @param scheme - the scheme.
   * @returns the header name as the scheme writes it, or `null` for a scheme that writes none: any
   *   other kind, and an API key in the query.
   */
  toApiKeyHeaderName(scheme: ISecuritySchemeModel): string | null {
    const { kind, apiKeyName, apiKeyLocation } = scheme;
    const isHeaderLocation =
      apiKeyLocation === ParameterLocation.header || apiKeyLocation === ParameterLocation.cookie;
    return kind === SecuritySchemeKind.apiKey && isHeaderLocation ? apiKeyName : null;
  }

  /** The roles of the options one scheme's credentials are read from. */
  private listCredentialRoles(scheme: ISecuritySchemeModel): CredentialRole[] {
    if (scheme.kind === SecuritySchemeKind.basic) {
      return [CredentialRole.username, CredentialRole.password];
    }
    return isClientCredentialsScheme(scheme)
      ? [CredentialRole.clientId, CredentialRole.clientSecret]
      : [CredentialRole.value];
  }
}
