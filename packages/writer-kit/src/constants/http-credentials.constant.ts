import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  CredentialRole,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';

import { HttpCredentialKind } from '../enums/http-credential-kind.enum.js';
import type { IHttpCredentials } from '../interfaces/i-http-credentials.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import { readmeBlockOmittedCode } from './readme-block-omitted-code.constant.js';
import { shellVariablePattern } from './shell-quote.constant.js';

/**
 * Resolves the credentials of a method's first security alternative for an HTTP snippet (F36, task
 * 716), each read from its option's environment variable, never a literal.
 *
 * @remarks
 * A variable that is not a shell variable name (`shellVariablePattern`) could run or split in a
 * reader's shell, so it leaves the snippet out with an `Unsupported/ReadmeBlockOmitted` Note naming
 * the option. An OAuth 2 scheme sends its token as a bearer scheme does (`findAccessTokenOption` with
 * `addBearerCredential`, ruling R84), and an operation that accepts several alternatives shows the first the spec
 * lists. Digest and a cookie key write none (UNCONFIRMED: Stainless's form for them).
 *
 * @param model - the SDK model, whose schemes and options the alternative names.
 * @param located - the method and the resources that reach it.
 * @returns the credentials and the findings.
 */
export function resolveHttpCredentials(
  model: ISdkModel,
  located: ILocatedResourceMethod,
): IHttpCredentials {
  const resolved: IHttpCredentials = { credentials: [], warnings: [] };
  for (const { schemeName } of located.method.securityAlternatives[0] ?? []) {
    const scheme = model.client.securitySchemes.find(({ name }) => name === schemeName);
    const options = model.client.options.filter(
      ({ securitySchemeName }) => securitySchemeName === schemeName,
    );
    if (scheme?.kind === SecuritySchemeKind.oauth2) {
      const token = findAccessTokenOption(options, model.client.className);
      addBearerCredential(scheme, token, located, resolved);
    } else if (scheme !== undefined) {
      addCredential(scheme, options, located, resolved);
    }
  }
  return resolved;
}

/** What an access token's variable is made from: the option's name and `read_env`. */
type TokenOption = Pick<IClientOptionModel, 'environmentVariable' | 'name'>;

/** Where a client's name in Pascal case starts a new word. */
const wordStartPattern = /(?<=[a-z0-9])(?=[A-Z])/gu;

/**
 * Finds what an OAuth 2 access token is read from: the option that takes the token itself, or, for a scheme of
 * client credentials, whose options ask a server for one, `<CLIENT>_ACCESS_TOKEN` (stainlex's own name).
 */
function findAccessTokenOption(
  options: readonly IClientOptionModel[],
  clientName: string,
): TokenOption {
  const option = options.find(({ credentialRole }) => credentialRole === CredentialRole.value);
  const variable = `${clientName.replace(wordStartPattern, '_')}_ACCESS_TOKEN`.toUpperCase();
  return option ?? { name: 'access_token', environmentVariable: variable };
}

/** Adds one scheme's credential, by its kind. */
function addCredential(
  scheme: ISecuritySchemeModel,
  options: readonly IClientOptionModel[],
  located: ILocatedResourceMethod,
  resolved: IHttpCredentials,
): void {
  const [token] = options;
  if (scheme.kind === SecuritySchemeKind.basic) {
    addBasicCredential(options, located, resolved);
  } else if (token !== undefined && scheme.kind === SecuritySchemeKind.bearer) {
    addBearerCredential(scheme, token, located, resolved);
  } else if (token !== undefined && scheme.kind === SecuritySchemeKind.apiKey) {
    addApiKey(scheme, token, located, resolved);
  }
}

/** Adds a bearer token, with the scheme's own keyword when it has one. */
function addBearerCredential(
  scheme: ISecuritySchemeModel,
  token: TokenOption,
  located: ILocatedResourceMethod,
  resolved: IHttpCredentials,
): void {
  const variable = resolveVariable(token, located, resolved);
  if (variable !== null) {
    const name = scheme.authKeyword ?? 'Bearer';
    resolved.credentials.push({ kind: HttpCredentialKind.bearer, name, variables: [variable] });
  }
}

/** Adds basic credentials, from the options whose roles name them. */
function addBasicCredential(
  options: readonly IClientOptionModel[],
  located: ILocatedResourceMethod,
  resolved: IHttpCredentials,
): void {
  const [username, password] = [CredentialRole.username, CredentialRole.password].map((role) =>
    options.find(({ credentialRole }) => credentialRole === role),
  );
  if (username === undefined || password === undefined) {
    return;
  }
  const usernameVariable = resolveVariable(username, located, resolved);
  const passwordVariable = resolveVariable(password, located, resolved);
  if (usernameVariable !== null && passwordVariable !== null) {
    const variables = [usernameVariable, passwordVariable];
    resolved.credentials.push({ kind: HttpCredentialKind.basic, name: '', variables });
  }
}

/** Adds an API key where its scheme sends it: a header or the query; a cookie key, none and no read. */
function addApiKey(
  scheme: ISecuritySchemeModel,
  token: IClientOptionModel,
  located: ILocatedResourceMethod,
  resolved: IHttpCredentials,
): void {
  const isQuery = scheme.apiKeyLocation === ParameterLocation.query;
  if (!isQuery && scheme.apiKeyLocation !== ParameterLocation.header) {
    return;
  }
  const variable = resolveVariable(token, located, resolved);
  if (variable !== null) {
    const kind = isQuery ? HttpCredentialKind.query : HttpCredentialKind.header;
    resolved.credentials.push({ kind, name: scheme.apiKeyName ?? '', variables: [variable] });
  }
}

/**
 * Names the variable an option's credential is read from: its `read_env`, else its name in upper
 * snake case (UNCONFIRMED: the variable Stainless names for an option with no `read_env`).
 *
 * @returns the variable, or `null` with a Note when it is not a shell variable name.
 */
function resolveVariable(
  option: TokenOption,
  located: ILocatedResourceMethod,
  resolved: IHttpCredentials,
): string | null {
  const variable =
    option.environmentVariable ?? option.name.replace(/[^A-Za-z0-9]+/gu, '_').toUpperCase();
  if (shellVariablePattern.test(variable)) {
    return variable;
  }
  const { method, resourcePath } = located;
  const cause = `option ${option.name} reads its credential from ${JSON.stringify(variable)}, which is not a shell variable name`;
  resolved.warnings.push({
    code: readmeBlockOmittedCode,
    severity: DiagnosticSeverity.note,
    specPointer: method.specPointer,
    configKeyPath: `client_settings.opts.${option.name}`,
    description: `method ${[...resourcePath, method.name].join('.')}: the curl and PowerShell snippets are left out, because ${cause}`,
    cause,
  });
  return null;
}
