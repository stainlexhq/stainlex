import {
  CredentialRole,
  type IClientModel,
  type IClientOptionModel,
  type ISecurityRequirementModel,
  type ISecuritySchemeModel,
  OptionTransportLocation,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';

/** The header `Authorization`, which a bearer, basic or OAuth2 scheme writes (F11 target contract 1, 3, 6). */
export const authorizationHeaderName = 'Authorization';

/**
 * Whether a scheme is an OAuth2 client-credentials flow, the one flow that generates token handling
 * (F11 contract 6): an OAuth2 scheme without a `tokenUrl` is sent its `value` as a bearer token.
 *
 * @param scheme - the scheme.
 * @returns `true` for a flow whose token the client fetches.
 */
export const isClientCredentialsScheme = (scheme: ISecuritySchemeModel): boolean =>
  scheme.kind === SecuritySchemeKind.oauth2 && scheme.tokenUrl !== null;

/**
 * Whether the client selects security per endpoint (F11 contract 5): per-endpoint security is on and
 * the client has a scheme to select. The one rule both sides read: the runtime keeps its `security`
 * request option (`RuntimeTemplateService`) and each method passes `security=`
 * (`renderSecurityArgument`) only when it holds, so a call never names an option the runtime lacks.
 *
 * @param client - the client model.
 * @returns `true` when the `security` option is written and passed.
 */
export const hasPerEndpointSecurity = ({
  isPerEndpointSecurity,
  securitySchemes,
}: Pick<IClientModel, 'isPerEndpointSecurity' | 'securitySchemes'>): boolean =>
  isPerEndpointSecurity && securitySchemes.length > 0;

/**
 * Whether a scheme sends its credential as a query parameter (F11 contract 2).
 *
 * @param scheme - the scheme.
 * @returns `true` for an API key sent in the query.
 */
export const isQueryKeyScheme = (scheme: ISecuritySchemeModel): boolean =>
  scheme.kind === SecuritySchemeKind.apiKey && scheme.apiKeyLocation === ParameterLocation.query;

/**
 * Reads a credential option as its scheme sends it (M5a task 478): a `send_as_query_param` that
 * repeats its API key scheme's own query parameter, name for name, is the scheme's placement, so
 * the scheme alone sends the key, once, and the option keeps no transport of its own. O names its
 * key both ways (`auth.security_scheme: ApiKeyAuth`, `in: query`, `name: key`, and
 * `send_as_query_param: key`) and sends it once, from `default_query`
 * (`O _client.py:378-386@b90fe1f`); the TypeScript writer treats the same repeat as lossless
 * (`SecuritySchemeShapeService.isSchemePlacement`). A repeat in a header has no pinned Python SDK,
 * so it keeps its transport and stays refused as `sent beside its scheme`.
 *
 * @param option - a client option.
 * @param schemes - the client's security schemes.
 * @returns the option without its transport when the scheme repeats it, else the option.
 */
export function toSchemeSentOption(
  option: IClientOptionModel,
  schemes: readonly ISecuritySchemeModel[],
): IClientOptionModel {
  const { securitySchemeName, transport } = option;
  const scheme = schemes.find(({ name }) => name === securitySchemeName);
  const isQueryRepeat =
    scheme !== undefined &&
    transport?.location === OptionTransportLocation.query &&
    isQueryKeyScheme(scheme) &&
    scheme.apiKeyName === transport.name;
  return isQueryRepeat ? { ...option, transport: null } : option;
}

/**
 * The header a scheme writes on every request it is sent with.
 *
 * @param scheme - the scheme.
 * @returns the header's name, or `null` for a query key, a digest scheme and a cookie key.
 */
export function resolveSchemeHeaderName(scheme: ISecuritySchemeModel): string | null {
  if (scheme.kind === SecuritySchemeKind.apiKey) {
    return scheme.apiKeyLocation === ParameterLocation.header ? scheme.apiKeyName : null;
  }
  return scheme.kind === SecuritySchemeKind.digest ? null : authorizationHeaderName;
}

/**
 * The credential parts a scheme is made of, each supplied by one client option (F11 "Linking options
 * to schemes").
 *
 * @param scheme - the scheme.
 * @returns the roles: username and password for basic, client id and secret for client
 *   credentials, else the one value.
 */
export function listRequiredRoles(scheme: ISecuritySchemeModel): readonly CredentialRole[] {
  if (scheme.kind === SecuritySchemeKind.basic) {
    return [CredentialRole.username, CredentialRole.password];
  }
  return isClientCredentialsScheme(scheme)
    ? [CredentialRole.clientId, CredentialRole.clientSecret]
    : [CredentialRole.value];
}

/**
 * Writes one security alternative as a Python dict: each scheme with the scopes it asks for.
 *
 * @param alternative - the schemes the alternative requires together.
 * @returns for example `{"OAuth": ["read"]}`, and `{}` for an alternative that needs none.
 */
export function renderSecurityAlternative(
  alternative: readonly ISecurityRequirementModel[],
): string {
  const entries = alternative.map(
    ({ schemeName, scopes }) =>
      `${JSON.stringify(schemeName)}: [${scopes.map((scope) => JSON.stringify(scope)).join(', ')}]`,
  );
  return `{${entries.join(', ')}}`;
}

/**
 * Writes a method's security alternatives as the Python list a request carries, which the client
 * picks the first satisfiable one of (F11 contract 5). An operation with no effective security needs
 * no credential, so it is the one empty alternative.
 *
 * @param alternatives - the method's effective alternatives.
 * @returns for example `[{}, {"ApiKeyAuth": []}]`.
 */
export function renderSecurityAlternatives(
  alternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
): string {
  const rendered = alternatives.map((alternative) => renderSecurityAlternative(alternative));
  return `[${(rendered.length === 0 ? ['{}'] : rendered).join(', ')}]`;
}

/**
 * The `security=` argument of a method's call: its alternatives (`renderSecurityAlternatives`) when
 * the client selects credentials per endpoint (F11 contract 5), else none.
 *
 * @param alternatives - the method's effective alternatives.
 * @param isPerEndpointSecurity - whether the client selects credentials per endpoint (`hasPerEndpointSecurity`).
 * @returns the argument's value, or `null` to send every scheme.
 */
export function renderSecurityArgument(
  alternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>,
  isPerEndpointSecurity: boolean,
): string | null {
  return isPerEndpointSecurity ? renderSecurityAlternatives(alternatives) : null;
}
