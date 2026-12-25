import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  CredentialRole,
  type IClientOptionModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';

import type { ICurlCredentials } from '../interfaces/i-curl-credentials.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import { readmeBlockOmittedCode } from './readme-block-omitted-code.constant.js';
import { quoteForShell, shellVariablePattern } from './shell-quote.constant.js';

/**
 * Writes the credentials of a method's first security alternative for a curl snippet (F36, task
 * 716), each read from its option's environment variable, never a literal.
 *
 * @remarks
 * Only the variable sits in double quotes (`"$ACME_API_KEY"`), so it expands; every literal around
 * it (the header name, the auth keyword) is single-quoted. A variable that is not a shell variable
 * name (`shellVariablePattern`) could run or split in a reader's shell, so it leaves the snippet out
 * with an `Unsupported/ReadmeBlockOmitted` Note naming the option. OAuth 2, digest and a cookie key
 * write none (UNCONFIRMED: Stainless's form for them).
 *
 * @param model - the SDK model, whose schemes and options the alternative names.
 * @param located - the method and the resources that reach it.
 * @returns the query keys, the options and the findings.
 */
export function renderCurlCredentials(
  model: ISdkModel,
  located: ILocatedResourceMethod,
): ICurlCredentials {
  const credentials: ICurlCredentials = { queryPairs: [], optionLines: [], warnings: [] };
  for (const { schemeName } of located.method.securityAlternatives[0] ?? []) {
    const scheme = model.client.securitySchemes.find(({ name }) => name === schemeName);
    const options = model.client.options.filter(
      ({ securitySchemeName }) => securitySchemeName === schemeName,
    );
    if (scheme !== undefined) {
      addCredential(scheme, options, located, credentials);
    }
  }
  return credentials;
}

/** Adds one scheme's credential, by its kind. */
function addCredential(
  scheme: ISecuritySchemeModel,
  options: readonly IClientOptionModel[],
  located: ILocatedResourceMethod,
  credentials: ICurlCredentials,
): void {
  const [token] = options;
  if (scheme.kind === SecuritySchemeKind.basic) {
    addBasicCredential(options, located, credentials);
  } else if (token !== undefined && scheme.kind === SecuritySchemeKind.bearer) {
    addBearerCredential(scheme, readEnvironment(token, located, credentials), credentials);
  } else if (token !== undefined && scheme.kind === SecuritySchemeKind.apiKey) {
    addApiKey(scheme, token, located, credentials);
  }
}

/** Adds a bearer token as `-H 'Authorization: Bearer '"$VARIABLE"`, or the scheme's own keyword. */
function addBearerCredential(
  scheme: ISecuritySchemeModel,
  tokenRead: string | null,
  credentials: ICurlCredentials,
): void {
  if (tokenRead !== null) {
    const keyword = scheme.authKeyword ?? 'Bearer';
    credentials.optionLines.push(`-H ${quoteForShell(`Authorization: ${keyword} `)}${tokenRead}`);
  }
}

/** Adds basic credentials as `-u "$ID":"$SECRET"`, from the options whose roles name them. */
function addBasicCredential(
  options: readonly IClientOptionModel[],
  located: ILocatedResourceMethod,
  credentials: ICurlCredentials,
): void {
  const [username, password] = [CredentialRole.username, CredentialRole.password].map((role) =>
    options.find(({ credentialRole }) => credentialRole === role),
  );
  if (username === undefined || password === undefined) {
    return;
  }
  const usernameRead = readEnvironment(username, located, credentials);
  const passwordRead = readEnvironment(password, located, credentials);
  if (usernameRead !== null && passwordRead !== null) {
    credentials.optionLines.push(`-u ${usernameRead}:${passwordRead}`);
  }
}

/** Adds an API key where its scheme sends it: a header or the query; a cookie key, none and no read. */
function addApiKey(
  scheme: ISecuritySchemeModel,
  token: IClientOptionModel,
  located: ILocatedResourceMethod,
  credentials: ICurlCredentials,
): void {
  const apiKeyName = scheme.apiKeyName ?? '';
  const isQuery = scheme.apiKeyLocation === ParameterLocation.query;
  if (!isQuery && scheme.apiKeyLocation !== ParameterLocation.header) {
    return;
  }
  const read = readEnvironment(token, located, credentials);
  if (read !== null && isQuery) {
    credentials.queryPairs.push({ name: encodeURIComponent(apiKeyName), read });
  } else if (read !== null) {
    credentials.optionLines.push(`-H ${quoteForShell(`${apiKeyName}: `)}${read}`);
  }
}

/**
 * Reads an option's credential from the shell: its `read_env` variable, else its name in upper
 * snake case (UNCONFIRMED: the variable Stainless names for an option with no `read_env`).
 *
 * @returns `"$VARIABLE"`, or `null` with a Note when the variable is not a shell variable name.
 */
function readEnvironment(
  option: IClientOptionModel,
  located: ILocatedResourceMethod,
  credentials: ICurlCredentials,
): string | null {
  const variable =
    option.environmentVariable ?? option.name.replace(/[^A-Za-z0-9]+/gu, '_').toUpperCase();
  if (shellVariablePattern.test(variable)) {
    return `"$${variable}"`;
  }
  const { method, resourcePath } = located;
  credentials.warnings.push({
    code: readmeBlockOmittedCode,
    severity: DiagnosticSeverity.note,
    specPointer: method.specPointer,
    configKeyPath: `client_settings.opts.${option.name}`,
    description: `method ${[...resourcePath, method.name].join('.')}: the curl snippet is left out, because option ${option.name} reads its credential from ${JSON.stringify(variable)}, which is not a shell variable name`,
  });
  return null;
}
