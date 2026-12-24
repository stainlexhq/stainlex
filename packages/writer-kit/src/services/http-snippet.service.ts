import {
  CredentialRole,
  HttpMethod,
  type IClientOptionModel,
  type IMethodModel,
  isSpreadBody,
  type ISdkModel,
  type ISecuritySchemeModel,
  listSpreadBodyFieldNames,
  ParameterLocation,
  RequestEncoding,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';

import { renderJsonText } from '../constants/json-text.constant.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { ICurlCredentials } from '../interfaces/i-curl-credentials.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { TestValue } from '../interfaces/i-test-value.js';
import type { SnippetValueService } from './snippet-value.service.js';
import { WireNameTestValueTypeReader } from './wire-name.test-value-type-reader.js';

/** What separates a curl snippet's options: a line continuation, then four spaces. */
const optionSeparator = ' \\\n    ';

/** The indentation of a JSON body's lines after its first, under the opening `-d '`. */
const bodyIndent = '        ';

/** The file a curl snippet uploads (UNCONFIRMED: no source shows Stainless's placeholder path). */
const uploadPath = '/path/to/file';

/**
 * Writes one method's curl snippet, target-neutral (F36, D173, E-10), for SDKJSON's
 * `snippets['http.curl']`.
 *
 * @remarks
 * - **URL.** The default environment's base URL, the path with its values filled, the query in the
 *   URL; quoted when it has a query, so an API key read there expands.
 * - **Values.** The method's README example, else each required parameter's value derived as the
 *   generated tests derive it, by wire name (`WireNameTestValueTypeReader`). A required value with no
 *   valid derivation leaves the snippet out; the language snippets raise `Test/ValueOmitted` for it.
 * - **Credentials.** The method's first security alternative, each credential read from its
 *   option's environment variable (`$ACME_API_KEY`), never a literal: bearer and API-key headers in
 *   double quotes so the variable expands, basic as `-u "$ID:$SECRET"`. OAuth 2 and digest write
 *   none (UNCONFIRMED: Stainless's form for them).
 * - **Body.** JSON as `-d`, pretty-printed in the shared field order; multipart as one `-F` a part,
 *   a file as `@/path/to/file`; a binary body as `--data-binary`. Any other encoding writes no
 *   snippet (UNCONFIRMED).
 * - **Method.** `-X` unless curl infers it: a GET with no body or a POST with one (UNCONFIRMED:
 *   whether Stainless writes `-X` for those).
 */
export class HttpSnippetService {
  /**
   * @param snippetValueService - finds the values a snippet sends.
   */
  constructor(private readonly snippetValueService: SnippetValueService) {}

  /**
   * Writes a method's curl snippet.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the snippet, LF line ends, no trailing LF; or `null` when the method is
   *   `document: false`, the client has no environment, a required value cannot be derived, or the
   *   body's encoding has no curl form here.
   */
  renderCurl(model: ISdkModel, located: ILocatedResourceMethod): string | null {
    const environment = model.client.environments[0];
    const { method } = located;
    const values = this.resolveValues(model, located);
    if (environment === undefined || !method.isDocumented || values === null) {
      return null;
    }
    const bodyLines = this.renderBody(method, values);
    const pathValues = values.filter(
      ({ parameter }) => parameter.location === ParameterLocation.path,
    );
    const path = this.fillPath(method.path, pathValues);
    if (bodyLines === null || path === null) {
      return null;
    }
    const credentials = this.renderCredentials(model, method);
    const queryPairs = [...this.listQueryPairs(values), ...credentials.queryPairs];
    const base = `${environment.baseUrl.replace(/\/+$/u, '')}${path}`;
    const url = queryPairs.length === 0 ? base : `"${base}?${queryPairs.join('&')}"`;
    return [
      `curl ${url}`,
      ...this.renderMethodOption(method, bodyLines.length > 0),
      ...this.renderHeaderOptions(values),
      ...credentials.optionLines,
      ...bodyLines,
    ].join(optionSeparator);
  }

  /**
   * Resolves the values: the README example's by wire name, a spread body's variant fields as its
   * body; else each required parameter's derived value.
   *
   * @returns the values in parameter order, or `null` when a required value cannot be derived.
   */
  private resolveValues(
    model: ISdkModel,
    located: ILocatedResourceMethod,
  ): IHttpSnippetValue[] | null {
    const { snippetValueService } = this;
    const { method } = located;
    const example = snippetValueService.findReadmeExample(model, located);
    if (example !== undefined) {
      return method.parameters.flatMap((parameter): IHttpSnippetValue[] => {
        const wireNames = isSpreadBody(method, parameter) ? listSpreadBodyFieldNames(method) : null;
        const value = wireNames === null ? example.params[parameter.wireName] : example.params;
        if (value === undefined) {
          return [];
        }
        const testValue = snippetValueService.toTestValue(value);
        return [{ parameter, value: this.keepEntries(testValue, wireNames) }];
      });
    }
    const context = snippetValueService.buildValueContext(
      model,
      located,
      new WireNameTestValueTypeReader(model),
    );
    const values: IHttpSnippetValue[] = [];
    for (const parameter of snippetValueService.listRequiredParameters(method, null)) {
      const entries = snippetValueService.deriveEntries(parameter, context, false);
      const [entry] = Array.isArray(entries) ? entries : [];
      if (entry === undefined) {
        return null;
      }
      values.push({ parameter, value: entry.value });
    }
    return values;
  }

  /**
   * Keeps only the named entries of an object value: a spread body's variant fields out of a README
   * example's params.
   *
   * @param value - the value.
   * @param wireNames - the entries kept, or `null` to keep the value whole.
   */
  private keepEntries(value: TestValue, wireNames: readonly string[] | null): TestValue {
    return wireNames === null || value.kind !== TestValueKind.object
      ? value
      : { ...value, entries: value.entries.filter(({ wireName }) => wireNames.includes(wireName)) };
  }

  /**
   * Fills a path's `{name}` templates with their values, URL-encoded.
   *
   * @returns the path, or `null` when a path value is not a scalar.
   */
  private fillPath(path: string, pathValues: readonly IHttpSnippetValue[]): string | null {
    let filled = path;
    for (const { parameter, value } of pathValues) {
      if (value.kind !== TestValueKind.scalar) {
        return null;
      }
      filled = filled.replaceAll(
        `{${parameter.wireName}}`,
        encodeURIComponent(String(value.value)),
      );
    }
    return filled;
  }

  /** The query's `name=value` pairs, URL-encoded, a list's items repeating the name. */
  private listQueryPairs(values: readonly IHttpSnippetValue[]): string[] {
    return values
      .filter(({ parameter }) => parameter.location === ParameterLocation.query)
      .flatMap(({ parameter, value }) => {
        const items = value.kind === TestValueKind.list ? value.items : [value];
        return items.flatMap((item) =>
          item.kind === TestValueKind.scalar
            ? [
                `${encodeURIComponent(parameter.wireName)}=${encodeURIComponent(String(item.value))}`,
              ]
            : [],
        );
      });
  }

  /** `-X <METHOD>`, unless curl infers the method (UNCONFIRMED). */
  private renderMethodOption(method: IMethodModel, hasBody: boolean): string[] {
    const isInferred =
      (method.httpMethod === HttpMethod.get && !hasBody) ||
      (method.httpMethod === HttpMethod.post && hasBody);
    return isInferred ? [] : [`-X ${method.httpMethod.toUpperCase()}`];
  }

  /** One `-H 'Name: value'` a header parameter with a scalar value. */
  private renderHeaderOptions(values: readonly IHttpSnippetValue[]): string[] {
    return values.flatMap(({ parameter, value }) =>
      parameter.location === ParameterLocation.header && value.kind === TestValueKind.scalar
        ? [`-H ${this.quote(`${parameter.wireName}: ${String(value.value)}`)}`]
        : [],
    );
  }

  /**
   * Writes the body's options from the body values.
   *
   * @returns the options, none when there is no body value, or `null` when the encoding or a value
   *   has no curl form here.
   */
  private renderBody(method: IMethodModel, values: readonly IHttpSnippetValue[]): string[] | null {
    const bodyValues = values.filter(
      ({ parameter }) => parameter.location === ParameterLocation.body,
    );
    if (bodyValues.length === 0) {
      return [];
    }
    const bodyWriters: Readonly<Partial<Record<RequestEncoding, () => string[] | null>>> = {
      [RequestEncoding.json]: () => this.renderJsonBody(method, bodyValues),
      [RequestEncoding.multipart]: () => this.renderParts(bodyValues),
      [RequestEncoding.binary]: () => [`--data-binary '@${uploadPath}'`],
    };
    const writeBody =
      method.requestEncoding === null ? undefined : bodyWriters[method.requestEncoding];
    return writeBody === undefined ? null : writeBody();
  }

  /**
   * Writes a JSON body as `-d`, pretty-printed: the body sent whole, or one entry a body field.
   *
   * @returns the options, or `null` when a value has no JSON form.
   */
  private renderJsonBody(
    method: IMethodModel,
    bodyValues: readonly IHttpSnippetValue[],
  ): string[] | null {
    const wholeBody = bodyValues.find(
      ({ parameter }) => parameter.wireName === method.bodyParameterName,
    );
    const body: TestValue = wholeBody?.value ?? {
      kind: TestValueKind.object,
      entries: bodyValues.map(({ parameter, value }) => ({
        wireName: parameter.wireName,
        value,
        isOptional: false,
      })),
    };
    const text = renderJsonText(body);
    if (text === null) {
      return null;
    }
    const indented = text.replaceAll('\n', `\n${bodyIndent}`);
    return ["-H 'Content-Type: application/json'", `-d ${this.quote(indented)}`];
  }

  /**
   * One `-F` a multipart part: a scalar as its text, a file as `@/path/to/file`, anything else as
   * its JSON on one line.
   */
  private renderParts(bodyValues: readonly IHttpSnippetValue[]): string[] | null {
    const parts = bodyValues.map(({ parameter, value }) => {
      if (value.kind === TestValueKind.file) {
        return `${parameter.wireName}=@${uploadPath}`;
      }
      const text =
        value.kind === TestValueKind.scalar ? String(value.value) : renderJsonText(value);
      return text === null ? null : `${parameter.wireName}=${text.replace(/\n\s*/gu, '')}`;
    });
    return parts.every((part): part is string => part !== null)
      ? parts.map((part) => `-F ${this.quote(part)}`)
      : null;
  }

  /**
   * Writes the credentials of the method's first security alternative, each read from its
   * option's environment variable.
   */
  private renderCredentials(model: ISdkModel, method: IMethodModel): ICurlCredentials {
    const credentials: ICurlCredentials = { queryPairs: [], optionLines: [] };
    for (const { schemeName } of method.securityAlternatives[0] ?? []) {
      const scheme = model.client.securitySchemes.find(({ name }) => name === schemeName);
      const options = model.client.options.filter(
        ({ securitySchemeName }) => securitySchemeName === schemeName,
      );
      if (scheme !== undefined) {
        this.addCredential(scheme, options, credentials);
      }
    }
    return credentials;
  }

  /** Adds one scheme's credential, by its kind; OAuth 2 and digest add none (UNCONFIRMED). */
  private addCredential(
    scheme: ISecuritySchemeModel,
    options: readonly IClientOptionModel[],
    credentials: ICurlCredentials,
  ): void {
    const [token] = options;
    const credentialWriters: Readonly<Partial<Record<SecuritySchemeKind, () => void>>> = {
      [SecuritySchemeKind.bearer]: () => this.addBearerCredential(scheme, token, credentials),
      [SecuritySchemeKind.basic]: () => this.addBasicCredential(options, credentials),
      [SecuritySchemeKind.apiKey]: () => this.addApiKey(scheme, token, credentials),
    };
    credentialWriters[scheme.kind]?.();
  }

  /** Adds a bearer token as `-H "Authorization: Bearer $VARIABLE"`, or the scheme's own keyword. */
  private addBearerCredential(
    scheme: ISecuritySchemeModel,
    token: IClientOptionModel | undefined,
    credentials: ICurlCredentials,
  ): void {
    if (token !== undefined) {
      const keyword = scheme.authKeyword ?? 'Bearer';
      credentials.optionLines.push(`-H "Authorization: ${keyword} ${this.readEnvironment(token)}"`);
    }
  }

  /** Adds basic credentials as `-u "$ID:$SECRET"`, from the options whose roles name them. */
  private addBasicCredential(
    options: readonly IClientOptionModel[],
    credentials: ICurlCredentials,
  ): void {
    const username = options.find(
      ({ credentialRole }) => credentialRole === CredentialRole.username,
    );
    const password = options.find(
      ({ credentialRole }) => credentialRole === CredentialRole.password,
    );
    if (username !== undefined && password !== undefined) {
      const reads = `${this.readEnvironment(username)}:${this.readEnvironment(password)}`;
      credentials.optionLines.push(`-u "${reads}"`);
    }
  }

  /** Adds an API key where its scheme sends it: a header or the query; a cookie key adds none. */
  private addApiKey(
    scheme: ISecuritySchemeModel,
    token: IClientOptionModel | undefined,
    credentials: ICurlCredentials,
  ): void {
    if (token === undefined) {
      return;
    }
    const read = this.readEnvironment(token);
    const apiKeyName = scheme.apiKeyName ?? '';
    if (scheme.apiKeyLocation === ParameterLocation.query) {
      credentials.queryPairs.push(`${encodeURIComponent(apiKeyName)}=${read}`);
    } else if (scheme.apiKeyLocation === ParameterLocation.header) {
      credentials.optionLines.push(`-H "${apiKeyName}: ${read}"`);
    }
  }

  /**
   * Reads an option's credential from the shell: `$` and its `read_env` variable, else its name in
   * upper snake case (UNCONFIRMED: the variable Stainless names for an option with no `read_env`).
   */
  private readEnvironment(option: IClientOptionModel): string {
    const variable =
      option.environmentVariable ?? option.name.replace(/[^A-Za-z0-9]+/gu, '_').toUpperCase();
    return `$${variable}`;
  }

  /** Quotes text for the shell in single quotes, each `'` in it closed, escaped and reopened. */
  private quote(text: string): string {
    return `'${text.replaceAll("'", "'\\''")}'`;
  }
}
