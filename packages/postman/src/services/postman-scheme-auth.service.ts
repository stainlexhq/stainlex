import {
  CredentialRole,
  ParameterLocation,
  SecuritySchemeKind,
  type ISecuritySchemeModel,
} from '@stainlex/sdk-model';

import type { IPostmanAuth } from '../interfaces/i-postman-auth.js';
import type { IPostmanAuthVariable } from '../interfaces/i-postman-auth-variable.js';
import type { IPostmanVariable } from '../interfaces/i-postman-variable.js';

/** The OAuth2 grant the SDK runs when a scheme has a client-credentials `tokenUrl` (F11). */
const clientCredentialsGrant = 'client_credentials';

/** The keyword HTTP Basic credentials are sent with when the scheme names none (F11). */
const basicKeyword = 'Basic';

/**
 * Writes the Postman auth of one security scheme a client option supplies (F49, design 2 §4.2).
 *
 * @remarks
 * Reads `ISecuritySchemeModel.kind`, `apiKeyName`, `apiKeyLocation`, `authKeyword`, `isBase64Disabled` and `tokenUrl`;
 * every credential is a `{{variable}}` of the options that supply the scheme, never a value.
 */
export class PostmanSchemeAuthService {
  /**
   * Builds the auth of a scheme.
   *
   * @param scheme - the scheme, which a client option supplies.
   * @param scopes - the OAuth2 scopes to ask for: the root's on the collection, the requirement's on a request.
   * @param variables - every auth variable; those of the scheme fill its parameters by role.
   * @returns the auth; a parameter whose role no option supplies is left out.
   */
  toSchemeAuth(
    scheme: ISecuritySchemeModel,
    scopes: readonly string[],
    variables: readonly IPostmanAuthVariable[],
  ): IPostmanAuth {
    const placeholderOf = (role: CredentialRole): string | null => {
      const variable = variables.find(
        (candidate) => candidate.schemeName === scheme.name && candidate.role === role,
      );
      return variable === undefined ? null : `{{${variable.key}}}`;
    };
    switch (scheme.kind) {
      case SecuritySchemeKind.bearer:
        return this.toBearerAuth(scheme, placeholderOf(CredentialRole.value));
      case SecuritySchemeKind.apiKey:
        return this.toApiKeyAuth(scheme, placeholderOf(CredentialRole.value));
      case SecuritySchemeKind.basic:
        return this.toBasicAuth(scheme, placeholderOf);
      case SecuritySchemeKind.digest:
        return { type: 'digest', digest: this.toUserParameters(placeholderOf) };
      case SecuritySchemeKind.oauth2:
        return this.toOAuth2Auth(scheme, scopes, placeholderOf);
    }
  }

  /**
   * `bearer` auth; with a custom `Authorization` keyword, an `apikey` header whose value is `<keyword> {{var}}`, since
   * Postman's `bearer` writes only `Bearer` (UNCONFIRMED R-6).
   */
  private toBearerAuth(scheme: ISecuritySchemeModel, token: string | null): IPostmanAuth {
    if (scheme.authKeyword === null) {
      return { type: 'bearer', bearer: this.toParameter('token', token) };
    }
    return this.toApiKeyParameters(
      'Authorization',
      `${scheme.authKeyword} ${token ?? ''}`,
      'header',
    );
  }

  /**
   * `basic` auth; with `disable_base64`, an `apikey` `Authorization` header `<keyword> {{username}}:{{password}}`, as
   * the SDK sends it unencoded. A custom keyword with base64 on stays `basic` (Postman encodes, but writes `Basic`);
   * `PostmanAuthService` notes it.
   */
  private toBasicAuth(
    scheme: ISecuritySchemeModel,
    placeholderOf: (role: CredentialRole) => string | null,
  ): IPostmanAuth {
    if (!scheme.isBase64Disabled) {
      return { type: 'basic', basic: this.toUserParameters(placeholderOf) };
    }
    const username = placeholderOf(CredentialRole.username) ?? '';
    const password = placeholderOf(CredentialRole.password) ?? '';
    return this.toApiKeyParameters(
      'Authorization',
      `${scheme.authKeyword ?? basicKeyword} ${username}:${password}`,
      'header',
    );
  }

  /** The `username` and `password` parameters of `basic` and `digest`. */
  private toUserParameters(
    placeholderOf: (role: CredentialRole) => string | null,
  ): IPostmanVariable[] {
    return [
      ...this.toParameter('username', placeholderOf(CredentialRole.username)),
      ...this.toParameter('password', placeholderOf(CredentialRole.password)),
    ];
  }

  /**
   * `apikey` auth in the scheme's header or query parameter. Postman's `apikey` has no cookie location, so a cookie
   * key is sent as the `Cookie` header `<name>={{var}}`.
   */
  private toApiKeyAuth(scheme: ISecuritySchemeModel, key: string | null): IPostmanAuth {
    const name = scheme.apiKeyName ?? '';
    if (scheme.apiKeyLocation === ParameterLocation.cookie) {
      return this.toApiKeyParameters('Cookie', `${name}=${key ?? ''}`, 'header');
    }
    const location = scheme.apiKeyLocation === ParameterLocation.query ? 'query' : 'header';
    return this.toApiKeyParameters(name, key ?? '', location);
  }

  /** `apikey` auth with its three parameters, in the converter's order. */
  private toApiKeyParameters(name: string, value: string, location: string): IPostmanAuth {
    return {
      type: 'apikey',
      apikey: [
        ...this.toParameter('key', name),
        ...this.toParameter('value', value),
        ...this.toParameter('in', location),
      ],
    };
  }

  /**
   * `oauth2` auth: the scopes and the client-credentials `tokenUrl` as written, the client id and secret, and the
   * access token, each a variable, each left out when the scheme or the options have none.
   */
  private toOAuth2Auth(
    scheme: ISecuritySchemeModel,
    scopes: readonly string[],
    placeholderOf: (role: CredentialRole) => string | null,
  ): IPostmanAuth {
    const hasTokenUrl = scheme.tokenUrl !== null;
    return {
      type: 'oauth2',
      oauth2: [
        ...this.toParameter('scope', scopes.length > 0 ? scopes.join(' ') : null),
        ...this.toParameter('accessTokenUrl', scheme.tokenUrl),
        ...this.toParameter('grant_type', hasTokenUrl ? clientCredentialsGrant : null),
        ...this.toParameter('clientId', placeholderOf(CredentialRole.clientId)),
        ...this.toParameter('clientSecret', placeholderOf(CredentialRole.clientSecret)),
        ...this.toParameter('accessToken', placeholderOf(CredentialRole.value)),
      ],
    };
  }

  /** One auth parameter, or none when there is no value. */
  private toParameter(key: string, value: string | null): IPostmanVariable[] {
    return value === null ? [] : [{ key, value, type: 'string' }];
  }
}
