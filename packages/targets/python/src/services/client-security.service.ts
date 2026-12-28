import { CredentialRole, type IClientModel } from '@stainlex/sdk-model';

import {
  authorizationHeaderName,
  hasPerEndpointSecurity,
  isClientCredentialsScheme,
  renderSecurityAlternative,
  resolveSchemeHeaderName,
} from '../constants/auth-scheme-shapes.constant.js';
import type { IClientAuthScheme } from '../interfaces/i-client-auth-scheme.js';
import type { IClientFlavour } from '../interfaces/i-client-flavour.js';
import type { IFlowOptionNames } from '../interfaces/i-flow-option-names.js';
import type { ClientAuthService } from './client-auth.service.js';
import type { ClientReplayService } from './client-replay.service.js';

/**
 * Writes what the client does per request about its credentials beyond the static ones: the
 * per-endpoint selection and the OAuth2 client-credentials token.
 *
 * @remarks
 * No admitted Python source shows either, so the behaviour follows the F11 contract and the shape is
 * private (M5 design §3.0.1, UNCONFIRMED). The option itself is shown by openai-python 2.53.0: a
 * per-request `security` (`FinalRequestOptions.security` `P _models.py:933,949@5e36cd3`,
 * `RequestOptions.security` `P _types.py:128@5e36cd3`, `make_request_options(security=...)`
 * `P _base_client.py:2095,2122-2123@5e36cd3`). Its value there is a per-scheme boolean dict, not a
 * list of alternatives, so the alternatives value stays private (UNCONFIRMED).
 * - Contract 5: with per-endpoint security each resource method passes its alternatives as the
 *   request's `security` option (`make_request_options(security=...)`, a private
 *   `FinalRequestOptions` field), and the client sends the first alternative whose credentials are
 *   all set, and nothing else. A request without the option sends every credential, as the contract
 *   has for one without its own security.
 * - Contract 6: the token is fetched by `OAuthTokens` and attached in `_prepare_options`, the hook
 *   the base client runs on every attempt (`I _base_client.py:915,986@12b6674`). Replaying a
 *   rejected call is `ClientReplayService`'s.
 */
export class ClientSecurityService {
  /**
   * @param clientAuthService - resolves the client's schemes and their options.
   * @param clientReplayService - writes the replay of a rejected call.
   */
  constructor(
    private readonly clientAuthService: ClientAuthService,
    private readonly clientReplayService: ClientReplayService,
  ) {}

  /**
   * Whether the client fetches a token: a scheme is an OAuth2 client-credentials flow.
   *
   * @param client - the client model.
   * @returns `true` when `_oauth.py` is written.
   */
  hasTokenManager(client: IClientModel): boolean {
    return client.securitySchemes.some(isClientCredentialsScheme);
  }

  /**
   * Whether the client adjusts each request's options: it selects per endpoint or attaches a token.
   *
   * @param client - the client model.
   * @returns `true` when `_prepare_options` is written.
   */
  hasPreparedOptions(client: IClientModel): boolean {
    return this.hasTokenManager(client) || hasPerEndpointSecurity(client);
  }

  /**
   * Writes the imports of the security members from the package.
   *
   * @param client - the client model.
   * @returns the import lines.
   */
  renderPackageImports(client: IClientModel): string[] {
    return [
      ...(this.hasPreparedOptions(client) ? ['from ._models import FinalRequestOptions'] : []),
      ...(this.hasTokenManager(client) ? this.clientReplayService.renderImports() : []),
    ];
  }

  /**
   * Writes the tables of per-endpoint security: what a request without its own security sends, and
   * the options each scheme is made of.
   *
   * @param client - the client model.
   * @returns the lines, or none without per-endpoint security.
   */
  renderModuleConstants(client: IClientModel): string[] {
    if (!hasPerEndpointSecurity(client)) {
      return [];
    }
    const root = client.securitySchemes.map(({ name, rootScopes }) => ({
      schemeName: name,
      scopes: rootScopes,
    }));
    const options = this.clientAuthService
      .resolveSchemes(client)
      .map(
        ({ scheme, optionsByRole }) =>
          `${JSON.stringify(scheme.name)}: [${[...optionsByRole.values()].map(({ name }) => JSON.stringify(name)).join(', ')}]`,
      );
    return [
      '# Every scheme with the scopes the root security asks of it: what a request without its own security sends.',
      `_ROOT_SECURITY: dict[str, list[str]] = ${renderSecurityAlternative(root)}`,
      '',
      '# The client options each scheme is made of, which the error for an unmet endpoint names.',
      `_SECURITY_OPTIONS = {${options.join(', ')}}`,
      '',
      '',
    ];
  }

  /**
   * Writes the creation of the token manager, in the constructor.
   *
   * @param client - the client model.
   * @param flavour - the class's side of the wire.
   * @returns the lines, or none without a token manager.
   */
  renderTokenManagerSetup(client: IClientModel, flavour: IClientFlavour): string[] {
    const flow = this.clientAuthService
      .resolveSchemes(client)
      .find(({ scheme }) => isClientCredentialsScheme(scheme));
    if (flow === undefined) {
      return [];
    }
    const { clientIdName, clientSecretName } = this.listFlowOptionNames(flow);
    const headers = this.clientAuthService
      .listHeaderSchemes(client)
      .flatMap(({ scheme }) => resolveSchemeHeaderName(scheme) ?? []);
    const params = this.clientAuthService
      .listQuerySchemes(client)
      .map(({ scheme }) => scheme.apiKeyName);
    return [
      `        self._oauth_tokens = ${flavour.classNamePrefix}OAuthTokens(`,
      '            self,',
      `            ${JSON.stringify(flow.scheme.tokenUrl)},`,
      `            lambda: (self.${clientIdName}, self.${clientSecretName}),`,
      `            omit_headers=${JSON.stringify(headers)},`,
      `            omit_params=${JSON.stringify(params)},`,
      '        )',
      '',
    ];
  }

  /**
   * Writes the members that select and attach the credentials of one request, and replay a
   * rejected call.
   *
   * @param client - the client model.
   * @param flavour - the class's side of the wire.
   * @returns the lines, indented as class members.
   */
  renderMembers(client: IClientModel, flavour: IClientFlavour): string[] {
    if (!this.hasPreparedOptions(client)) {
      return [];
    }
    return [
      ...(client.isPerEndpointSecurity ? this.renderSelection(client) : []),
      ...this.renderPrepareOptions(client, flavour),
      ...(this.hasTokenManager(client) ? this.clientReplayService.renderReplay(flavour) : []),
    ];
  }

  /** Writes `_select_security` and `_has_credentials`, which asks only for the optional credentials: a required one is always set. */
  private renderSelection(client: IClientModel): string[] {
    const schemes = this.clientAuthService.resolveSchemes(client);
    return [
      '    def _select_security(self, options: FinalRequestOptions) -> dict[str, list[str]]:',
      '        alternatives = options.security',
      '        if alternatives is None:',
      '            return _ROOT_SECURITY',
      '        for alternative in alternatives:',
      '            if all(self._has_credentials(name) for name in alternative):',
      '                return alternative',
      '        needed = " or ".join(',
      '            " and ".join(option for name in alternative for option in _SECURITY_OPTIONS.get(name, [name]))',
      '            for alternative in alternatives',
      '        )',
      `        raise ${client.className}Error(f"Could not resolve authentication for this request. Expected {needed} to be set.")`,
      '',
      '    def _has_credentials(self, scheme: str) -> bool:',
      ...schemes.flatMap(({ scheme, optionsByRole }) => {
        const checks = [...optionsByRole.values()]
          .filter(({ isRequired }) => !isRequired)
          .map(({ name }) => `self.${name} is not None`);
        return [
          `        if scheme == ${JSON.stringify(scheme.name)}:`,
          `            return ${checks.length === 0 ? 'True' : checks.join(' and ')}`,
        ];
      }),
      '        return False',
      '',
    ];
  }

  /** Writes `_prepare_options`: leave out what the request does not send, and add the token. */
  private renderPrepareOptions(client: IClientModel, flavour: IClientFlavour): string[] {
    const schemes = this.clientAuthService.resolveSchemes(client);
    const asyncWord = flavour.isAsync ? 'async ' : '';
    const awaitWord = flavour.isAsync ? 'await ' : '';
    const flow = schemes.find(({ scheme }) => isClientCredentialsScheme(scheme));
    const selected = client.isPerEndpointSecurity
      ? 'self._select_security(options)'
      : renderSecurityAlternative(
          client.securitySchemes
            .filter(isClientCredentialsScheme)
            .map(({ name, rootScopes }) => ({ schemeName: name, scopes: rootScopes })),
        );
    return [
      '    @override',
      `    ${asyncWord}def _prepare_options(self, options: FinalRequestOptions) -> FinalRequestOptions:`,
      `        options = ${awaitWord}super()._prepare_options(options)`,
      `        selected = ${selected}`,
      '        headers: dict[str, str | Omit] = {}',
      '        params: dict[str, object] = {}',
      ...(client.isPerEndpointSecurity
        ? schemes
            .filter(({ scheme }) => !isClientCredentialsScheme(scheme))
            .flatMap((scheme) => this.renderOmission(scheme))
        : []),
      ...(flow === undefined
        ? []
        : [
            ...this.clientReplayService.renderAttemptState(),
            ...this.renderTokenAttachment(flow, awaitWord),
          ]),
      '        options.headers = {**headers, **(options.headers or {})}',
      '        options.params = {**params, **options.params}',
      '        return options',
      '',
    ];
  }

  /** Writes the line that leaves a scheme's credential out of a request that does not select it. */
  private renderOmission({ scheme }: IClientAuthScheme): string[] {
    const header = resolveSchemeHeaderName(scheme);
    const target =
      header === null
        ? `params[${JSON.stringify(scheme.apiKeyName)}]`
        : `headers[${JSON.stringify(header)}]`;
    return [
      `        if ${JSON.stringify(scheme.name)} not in selected:`,
      `            ${target} = Omit()`,
    ];
  }

  /** Writes the token's attachment: a caller's own `Authorization` header is left as it is. */
  private renderTokenAttachment(flow: IClientAuthScheme, awaitWord: string): string[] {
    const set = [...flow.optionsByRole.values()]
      .filter(({ isRequired }) => !isRequired)
      .map(({ name }) => `self.${name} is not None`);
    const conditions = [
      `${JSON.stringify(flow.scheme.name)} in selected`,
      ...set,
      'not any(name.lower() == "authorization" for name in options.headers or {})',
    ];
    return [
      `        if ${conditions.join(' and ')}:`,
      `            token = ${awaitWord}self._oauth_tokens.get(selected[${JSON.stringify(flow.scheme.name)}])`,
      '            state.token = token',
      `            headers["${authorizationHeaderName}"] = f"${flow.scheme.authKeyword ?? 'Bearer'} {token}"`,
    ];
  }

  /** The names of a flow's client id and client secret options. */
  private listFlowOptionNames({ optionsByRole }: IClientAuthScheme): IFlowOptionNames {
    return {
      clientIdName: optionsByRole.get(CredentialRole.clientId)?.name ?? '',
      clientSecretName: optionsByRole.get(CredentialRole.clientSecret)?.name ?? '',
    };
  }
}
