import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import {
  authorizationHeaderName,
  isClientCredentialsScheme,
  isQueryKeyScheme,
  listRequiredRoles,
  resolveSchemeHeaderName,
} from '../constants/auth-scheme-shapes.constant.js';
import { pythonClientRefusalRows } from '../constants/python-client-refusal-rows.constant.js';
import { schemeScopeRules } from '../constants/unwritable-shape-rules.constant.js';
import type { IAuthSchemeRefusal } from '../interfaces/i-auth-scheme-refusal.js';
import type { IClientAuthScheme } from '../interfaces/i-client-auth-scheme.js';
import type { PythonNamingService } from './python-naming.service.js';

/** The text that ends a helper's name: `_bearer_auth`, `_api_key_auth`. */
const helperSuffix = '_auth';

/**
 * Writes the credentials a generated client class sends on every request: `auth_headers` with one
 * helper per scheme, the query key in `default_query` and `_validate_headers`.
 *
 * @remarks
 * - One bearer scheme with a required token is I's shape (`I _client.py:143-146@12b6674`).
 * - Otherwise each header scheme is a helper property that gives `{}` while a credential it is made
 *   of is unset, and `auth_headers` merges them (`A _client.py:157-172@40155da`).
 * - An API key in the query is the `default_query` override (`O _client.py:378-386@b90fe1f`).
 * - When every credential is optional and no security alternative is `{}`, `_validate_headers`
 *   raises a `TypeError` unless one of the headers is set or explicitly omitted
 *   (`A _client.py:185-198@40155da`).
 * - Basic and OAuth2 have no Python source: they follow the F11 contract in the helper shape
 *   (UNCONFIRMED). An OAuth2 client-credentials token is not here: it needs a request
 *   (`ClientSecurityService`).
 * - A helper is named after its scheme, which A's two helpers agree with but the pinned config
 *   cannot confirm (UNCONFIRMED).
 */
export class ClientAuthService {
  /**
   * @param pythonNamingService - names each scheme's helper.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /**
   * Pairs each scheme of the client with its options.
   *
   * @param client - the client model.
   * @returns the schemes, in the client's order.
   */
  resolveSchemes(client: IClientModel): IClientAuthScheme[] {
    return client.securitySchemes.map((scheme) => {
      const stem = this.pythonNamingService.toMemberName(scheme.name);
      return {
        scheme,
        optionsByRole: new Map(
          client.options
            .filter(({ securitySchemeName }) => securitySchemeName === scheme.name)
            .map((option) => [option.credentialRole ?? CredentialRole.value, option]),
        ),
        helperName: `_${stem.endsWith(helperSuffix) ? stem : `${stem}${helperSuffix}`}`,
      };
    });
  }

  /**
   * Lists why a scheme cannot be written: a kind the skeleton leaves out, a credential no option
   * supplies, or a header another scheme already writes (one of the two would be lost silently).
   *
   * @param client - the client model.
   * @returns one refusal per reason.
   */
  findUnwritableSchemes(client: IClientModel): IAuthSchemeRefusal[] {
    const writtenHeaders = new Set<string>();
    return this.resolveSchemes(client).flatMap(({ scheme, optionsByRole }) => {
      const subject = {
        description: `security scheme ${scheme.name}`,
        specPointer: scheme.specPointer,
        configKeyPath: null,
        name: scheme.name,
      };
      const refusals: IShapeRefusal[] = [
        ...schemeScopeRules.filter((rule) => rule.isRefused(scheme)).map(({ row }) => ({ row })),
        ...listRequiredRoles(scheme)
          .filter((role) => !optionsByRole.has(role))
          .map((role) => ({
            row: pythonClientRefusalRows.schemeWithoutOption,
            reason: `no client option for its ${role}`,
          })),
      ];
      const header = resolveSchemeHeaderName(scheme)?.toLowerCase() ?? null;
      if (header !== null && writtenHeaders.has(header)) {
        refusals.push({
          row: pythonClientRefusalRows.schemeHeaderTaken,
          reason: `it writes the ${header} header another scheme writes`,
        });
      }
      if (header !== null) {
        writtenHeaders.add(header);
      }
      return refusals.map((refusal) => ({ subject, ...refusal }));
    });
  }

  /**
   * Lists the schemes whose credential is written in a header on every request: bearer, basic,
   * API keys in a header and OAuth2 without a token URL. A client-credentials token and a query key
   * are not among them.
   *
   * @param client - the client model.
   * @returns the schemes.
   */
  listHeaderSchemes(client: IClientModel): IClientAuthScheme[] {
    return this.resolveSchemes(client).filter(
      ({ scheme }) =>
        resolveSchemeHeaderName(scheme) !== null && !isClientCredentialsScheme(scheme),
    );
  }

  /**
   * Lists the schemes whose key is a query parameter.
   *
   * @param client - the client model.
   * @returns the schemes.
   */
  listQuerySchemes(client: IClientModel): IClientAuthScheme[] {
    return this.resolveSchemes(client).filter(({ scheme }) => isQueryKeyScheme(scheme));
  }

  /**
   * Names the standard library modules the auth members import.
   *
   * @param client - the client model.
   * @returns `base64` for basic credentials.
   */
  listStandardModules(client: IClientModel): string[] {
    return client.securitySchemes.some(({ kind }) => kind === SecuritySchemeKind.basic)
      ? ['base64']
      : [];
  }

  /**
   * Lists the schemes that write a header on a request, an OAuth2 client-credentials token's
   * `Authorization` included, which `_prepare_options` adds before the headers are validated.
   *
   * @param client - the client model.
   * @returns the schemes.
   */
  listValidatedSchemes(client: IClientModel): IClientAuthScheme[] {
    return this.resolveSchemes(client).filter(
      ({ scheme }) => resolveSchemeHeaderName(scheme) !== null,
    );
  }

  /**
   * Whether the client writes `_validate_headers`: it has a header to check, no per-endpoint
   * selection (which has its own error), no required credential (which fails at construction) and
   * no `{}` security alternative, which lets a request go without one (the Honcho pin writes none,
   * `H src/honcho_core/_client.py@9be4f05`, R51).
   *
   * @param client - the client model.
   * @returns `true` when it is written.
   */
  hasHeaderValidation(client: IClientModel): boolean {
    return (
      !client.isPerEndpointSecurity &&
      !client.isAuthenticationOptional &&
      this.listValidatedSchemes(client).length > 0 &&
      client.options.every(
        ({ isRequired, securitySchemeName }) => securitySchemeName === null || !isRequired,
      )
    );
  }

  /**
   * Writes `auth_headers` and the helper of each header scheme.
   *
   * @param client - the client model.
   * @returns the lines, indented as class members.
   */
  renderAuthHeaders(client: IClientModel): string[] {
    const schemes = this.listHeaderSchemes(client);
    const [only] = schemes;
    if (only === undefined) {
      return this.renderAuthHeadersMember(['        return {}']);
    }
    const [valueOption] = [...only.optionsByRole.values()];
    if (
      schemes.length === 1 &&
      client.securitySchemes.length === 1 &&
      only.scheme.kind === SecuritySchemeKind.bearer &&
      valueOption?.isRequired === true
    ) {
      return this.renderAuthHeadersMember([
        `        ${valueOption.name} = self.${valueOption.name}`,
        `        return {"${authorizationHeaderName}": f"${only.scheme.authKeyword ?? 'Bearer'} {${valueOption.name}}"}`,
      ]);
    }
    return [
      ...this.renderAuthHeadersMember([
        `        return {${schemes.map(({ helperName }) => `**self.${helperName}`).join(', ')}}`,
      ]),
      ...schemes.flatMap((scheme) => this.renderHelper(scheme)),
    ];
  }

  /** Writes the `auth_headers` property around its body. */
  private renderAuthHeadersMember(body: string[]): string[] {
    return [
      '    @property',
      '    @override',
      '    def auth_headers(self) -> dict[str, str]:',
      ...body,
      '',
    ];
  }

  /** Writes one scheme's helper: `{}` while an optional credential of it is unset, else its header. */
  private renderHelper({ scheme, optionsByRole, helperName }: IClientAuthScheme): string[] {
    const options = [...optionsByRole.values()];
    const optional = options.filter(({ isRequired }) => !isRequired);
    const header = resolveSchemeHeaderName(scheme) ?? authorizationHeaderName;
    return [
      '    @property',
      `    def ${helperName}(self) -> dict[str, str]:`,
      ...options.map(({ name }) => `        ${name} = self.${name}`),
      ...(optional.length === 0
        ? []
        : [
            `        if ${optional.map(({ name }) => `${name} is None`).join(' or ')}:`,
            '            return {}',
          ]),
      ...this.renderCredentialSetup(scheme, optionsByRole),
      `        return {"${header}": ${this.renderCredentialValue(scheme, options)}}`,
      '',
    ];
  }

  /** Writes the line that builds a basic credential: the pair, encoded unless `disable_base64`. */
  private renderCredentialSetup(
    scheme: IClientAuthScheme['scheme'],
    optionsByRole: IClientAuthScheme['optionsByRole'],
  ): string[] {
    if (scheme.kind !== SecuritySchemeKind.basic) {
      return [];
    }
    const username = optionsByRole.get(CredentialRole.username)?.name ?? '';
    const password = optionsByRole.get(CredentialRole.password)?.name ?? '';
    return [
      `        credentials = f"{${username}}:{${password}}"`,
      ...(scheme.isBase64Disabled
        ? []
        : ['        credentials = base64.b64encode(credentials.encode()).decode()']),
    ];
  }

  /** The Python expression of a helper's header value: the key, or the keyword and the credential. */
  private renderCredentialValue(
    scheme: IClientAuthScheme['scheme'],
    [value]: readonly IClientOptionModel[],
  ): string {
    const name = value?.name ?? '';
    if (scheme.kind === SecuritySchemeKind.apiKey) {
      return name;
    }
    return scheme.kind === SecuritySchemeKind.basic
      ? `f"${scheme.authKeyword ?? 'Basic'} {credentials}"`
      : `f"${scheme.authKeyword ?? 'Bearer'} {${name}}"`;
  }

  /**
   * Writes the `default_query` override that adds each query key, the call's own query last.
   *
   * @param client - the client model.
   * @returns the lines, or none for a client without a query key.
   */
  renderDefaultQuery(client: IClientModel): string[] {
    const schemes = this.listQuerySchemes(client);
    if (schemes.length === 0) {
      return [];
    }
    return [
      '    @property',
      '    @override',
      '    def default_query(self) -> dict[str, object]:',
      '        return {',
      '            **super().default_query,',
      ...schemes.flatMap(({ scheme, optionsByRole }) => {
        const [option] = [...optionsByRole.values()];
        const entry = `${JSON.stringify(scheme.apiKeyName)}: self.${option?.name ?? ''}`;
        return [
          option?.isRequired === true
            ? `            ${entry},`
            : `            **({${entry}} if self.${option?.name ?? ''} is not None else {}),`,
        ];
      }),
      '            **self._custom_query,',
      '        }',
      '',
    ];
  }

  /**
   * Writes `_validate_headers` (`A _client.py:185-198@40155da`, three conditions that fold into two):
   * valid when a credential is set or one of the headers is explicitly omitted, else a `TypeError`
   * that says what to set. A set query key also makes it valid, which has no source (UNCONFIRMED).
   *
   * @param client - the client model.
   * @returns the lines, or none when the client does not validate.
   */
  renderValidateHeaders(client: IClientModel): string[] {
    if (!this.hasHeaderValidation(client)) {
      return [];
    }
    const schemes = this.resolveSchemes(client);
    const headers = [
      ...new Set(
        this.listValidatedSchemes(client).flatMap(
          ({ scheme }) => resolveSchemeHeaderName(scheme) ?? [],
        ),
      ),
    ];
    const groups = schemes.map(({ optionsByRole }) =>
      [...optionsByRole.values()].map(({ name }) => name).join(' and '),
    );
    const expected = groups.length === 1 ? groups.join('') : `either ${this.joinWords(groups)}`;
    const named = headers.map((header) => `\`${header}\``);
    const omitted =
      headers.length === 1
        ? `the ${named.join('')} header`
        : `one of the ${this.joinWords(named)} headers`;
    const message = `"Could not resolve authentication method. Expected ${expected} to be set. Or for ${omitted} to be explicitly omitted"`;
    const querySet = this.listQuerySchemes(client).flatMap(({ optionsByRole }) =>
      [...optionsByRole.values()].map(({ name }) => `self.${name} is not None`),
    );
    return [
      '    @override',
      '    def _validate_headers(self, headers: Headers, custom_headers: Headers) -> None:',
      `        if ${[...headers.map((header) => `headers.get(${JSON.stringify(header)})`), ...querySet].join(' or ')}:`,
      '            # valid',
      '            return',
      '',
      `        if ${headers.map((header) => `isinstance(custom_headers.get(${JSON.stringify(header)}), Omit)`).join(' or ')}:`,
      '            return',
      '',
      '        raise TypeError(',
      `            ${this.toSingleQuoted(message)}`,
      '        )',
      '',
    ];
  }

  /** Joins words as A writes them: `a or b`, and `a, b or c` for more. */
  private joinWords(words: readonly string[]): string {
    return words.length < 2
      ? words.join('')
      : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1] ?? ''}`;
  }

  /** Quotes a message in single quotes, as A writes this one, so its own double quotes stay as they are. */
  private toSingleQuoted(message: string): string {
    return `'${message.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  }
}
