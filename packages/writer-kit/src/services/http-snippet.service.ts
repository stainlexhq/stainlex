import {
  HttpMethod,
  type IMethodModel,
  type IParameterModel,
  type IReadmeExampleModel,
  isSpreadBody,
  type ISdkModel,
  listSpreadBodyFieldNames,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';

import { renderCurlCredentials } from '../constants/curl-credentials.constant.js';
import { renderJsonText } from '../constants/json-text.constant.js';
import { quoteForShell } from '../constants/shell-quote.constant.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { ICurlCredentials } from '../interfaces/i-curl-credentials.js';
import type { ICurlQueryCredential } from '../interfaces/i-curl-query-credential.js';
import type { ICurlSnippetOutcome } from '../interfaces/i-curl-snippet-outcome.js';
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

/** The characters curl reads as a URL glob (`{a,b}`, `[1-3]`), which `-g` turns off. */
const curlGlobPattern = /[{}[\]]/u;

/** The value that asks a dual-mode method for its stream. */
const streamValue: TestValue = { kind: TestValueKind.scalar, value: true };

/** A file value, the one every upload sends. */
const fileValue: TestValue = { kind: TestValueKind.file };

/**
 * Writes one method's curl snippet, target-neutral (F36, D173, E-10), for SDKJSON's
 * `snippets['http.curl']`.
 *
 * @remarks
 * - **Shell safety.** Every literal piece is single-quoted (`quoteForShell`); only a credential's
 *   variable sits in double quotes, and only when it is a shell variable name (`renderCurlCredentials`),
 *   so no config or spec string can expand or run in a reader's shell.
 * - **URL.** The default environment's base URL, the path with its values filled, the query in the
 *   URL; always quoted, and with `-g` when it holds a brace or a bracket (a `{region}` server
 *   template), so curl does not glob it. An API key read in the query follows as `'&name='"$VAR"`.
 * - **Values.** The method's README example, its `file_param` sent as the upload file; else each
 *   required parameter's value derived as the generated tests derive it, by wire name
 *   (`WireNameTestValueTypeReader`). A required value with no valid derivation, or one the example
 *   leaves out that is no file, leaves the snippet out; the language snippets raise
 *   `Test/ValueOmitted` for it. A `null` path value leaves it out too; a `null` query or header value
 *   is not sent.
 * - **Body.** JSON as `-d`, pretty-printed in the shared field order; multipart as one
 *   `--form-string` a text part, so a value starting `@` or `<` is never read as a file, and a file
 *   as `-F 'name=@/path/to/file'`; a binary body as `--data-binary`. Any other encoding writes no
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
   * @returns the snippet; or `null` when it is left out (`renderCurlSnippet` says why).
   */
  renderCurl(model: ISdkModel, located: ILocatedResourceMethod): string | null {
    return this.renderCurlSnippet(model, located).snippet;
  }

  /**
   * Writes a method's curl snippet, with the findings that leave it out.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the snippet, or `null` with no finding when the method is `document: false`, the client
   *   has no environment, a required value cannot be sent or the body's encoding has no curl form
   *   here; or `null` with the finding of a credential variable that is not a shell name.
   */
  renderCurlSnippet(model: ISdkModel, located: ILocatedResourceMethod): ICurlSnippetOutcome {
    const environment = model.client.environments[0];
    const { method } = located;
    if (environment === undefined || !method.isDocumented) {
      return { snippet: null, warnings: [] };
    }
    const credentials = renderCurlCredentials(model, located);
    if (credentials.warnings.length > 0) {
      return { snippet: null, warnings: credentials.warnings };
    }
    const values = this.resolveValues(model, located);
    const snippet =
      values === null ? null : this.assembleCurl(environment.baseUrl, method, values, credentials);
    return { snippet, warnings: [] };
  }

  /**
   * Assembles the snippet from its values and credentials: the URL, the headers and credentials,
   * then the body.
   *
   * @returns the snippet, or `null` when a path value or the body has no curl form here.
   */
  private assembleCurl(
    baseUrl: string,
    method: IMethodModel,
    values: readonly IHttpSnippetValue[],
    credentials: ICurlCredentials,
  ): string | null {
    const bodyLines = this.renderBody(method, values);
    const url = this.buildUrl(baseUrl, method.path, values, credentials.queryPairs);
    if (bodyLines === null || url === null) {
      return null;
    }
    const optionLines = [...this.renderHeaderOptions(values), ...credentials.optionLines];
    return this.joinOptions(url, method, optionLines, bodyLines);
  }

  /**
   * Joins a curl snippet's options, one a line: the URL, the method when curl does not infer it,
   * the headers and credentials, then the body.
   */
  private joinOptions(
    url: string,
    method: IMethodModel,
    optionLines: readonly string[],
    bodyLines: readonly string[],
  ): string {
    const globOff = curlGlobPattern.test(url) ? ['-g'] : [];
    return [
      `curl ${url}`,
      ...globOff,
      ...this.renderMethodOption(method, bodyLines.length > 0),
      ...optionLines,
      ...bodyLines,
    ].join(optionSeparator);
  }

  /**
   * Resolves the values: the README example's, else each required parameter's derived value.
   *
   * @returns the values in parameter order, or `null` when a required value cannot be sent.
   */
  private resolveValues(
    model: ISdkModel,
    located: ILocatedResourceMethod,
  ): IHttpSnippetValue[] | null {
    const { snippetValueService } = this;
    const example = snippetValueService.findReadmeExample(model, located);
    if (example !== undefined) {
      return this.readExampleValues(located, example);
    }
    const context = snippetValueService.buildValueContext(
      model,
      located,
      new WireNameTestValueTypeReader(model),
    );
    const values: IHttpSnippetValue[] = [];
    for (const parameter of snippetValueService.listRequiredParameters(located.method, null)) {
      const entries = snippetValueService.deriveEntries(parameter, context, false);
      const [entry] = Array.isArray(entries) ? entries : [];
      if (entry === undefined) {
        return null;
      }
      values.push({ parameter, value: entry.value });
    }
    const composed = snippetValueService.deriveComposedEntries(located.method, context);
    return [
      ...values,
      ...composed.map(({ wireName, value }) => ({
        parameter: { wireName, location: ParameterLocation.body },
        value,
      })),
    ];
  }

  /**
   * Reads a README example's values by wire name, a spread body's variant fields as its body, and
   * the two values the README sections supply themselves: its `file_param` as the upload file, and a
   * required stream discriminator as `true`.
   *
   * @returns the values in parameter order, or `null` when the example leaves out any other required
   *   value, which the SDK model never lets through (`ReadmeExample/MissingParam`).
   */
  private readExampleValues(
    located: ILocatedResourceMethod,
    example: IReadmeExampleModel,
  ): IHttpSnippetValue[] | null {
    const { method } = located;
    const gaps = this.snippetValueService.listExampleGaps(located, example, null);
    const discriminator = method.streaming?.paramDiscriminator;
    const isSupplied = ({ wireName }: IParameterModel): boolean =>
      wireName === example.fileParam || wireName === discriminator;
    if (!gaps.every(isSupplied)) {
      return null;
    }
    return method.parameters.flatMap((parameter): IHttpSnippetValue[] => {
      if (gaps.includes(parameter)) {
        const isFile = parameter.wireName === example.fileParam;
        return [{ parameter, value: isFile ? fileValue : streamValue }];
      }
      const wireNames = isSpreadBody(method, parameter) ? listSpreadBodyFieldNames(method) : null;
      const value = wireNames === null ? example.params[parameter.wireName] : example.params;
      if (value === undefined) {
        return [];
      }
      const testValue = this.snippetValueService.toTestValue(value);
      return [{ parameter, value: this.keepEntries(testValue, wireNames) }];
    });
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
   * @returns the path, or `null` when a path value is not a scalar, or is `null`.
   */
  private fillPath(path: string, values: readonly IHttpSnippetValue[]): string | null {
    let filled = path;
    for (const { parameter, value } of values) {
      if (parameter.location !== ParameterLocation.path) {
        continue;
      }
      if (value.kind !== TestValueKind.scalar || value.value === null) {
        return null;
      }
      const text = encodeURIComponent(String(value.value));
      filled = filled.replaceAll(`{${parameter.wireName}}`, text);
    }
    return filled;
  }

  /** The query's `name=value` pairs, URL-encoded, a list's items repeating the name; `null` is not sent. */
  private listQueryPairs(values: readonly IHttpSnippetValue[]): string[] {
    return values
      .filter(({ parameter }) => parameter.location === ParameterLocation.query)
      .flatMap(({ parameter, value }) => {
        const items = value.kind === TestValueKind.list ? value.items : [value];
        return items.flatMap((item) =>
          item.kind === TestValueKind.scalar && item.value !== null
            ? [
                `${encodeURIComponent(parameter.wireName)}=${encodeURIComponent(String(item.value))}`,
              ]
            : [],
        );
      });
  }

  /**
   * Writes the URL, always quoted: the base URL, the path with its values filled and the query,
   * single-quoted, each API key read in the query appended as `'&name='"$VAR"`, so the variable
   * alone expands.
   *
   * @param baseUrl - the default environment's base URL.
   * @param path - the method's path template.
   * @param values - the values, whose path and query ones the URL carries.
   * @param credentials - the API keys the query carries.
   * @returns the URL, or `null` when a path value cannot be written.
   */
  private buildUrl(
    baseUrl: string,
    path: string,
    values: readonly IHttpSnippetValue[],
    credentials: readonly ICurlQueryCredential[],
  ): string | null {
    const filledPath = this.fillPath(path, values);
    if (filledPath === null) {
      return null;
    }
    const queryPairs = this.listQueryPairs(values);
    const query = queryPairs.length === 0 ? '' : `?${queryPairs.join('&')}`;
    const reads = credentials.map(({ name, read }, index) => {
      const separator = query === '' && index === 0 ? '?' : '&';
      return `${quoteForShell(`${separator}${name}=`)}${read}`;
    });
    const base = baseUrl.replace(/[/]+$/u, '');
    return `${quoteForShell(`${base}${filledPath}${query}`)}${reads.join('')}`;
  }

  /** `-X <METHOD>`, unless curl infers the method (UNCONFIRMED). */
  private renderMethodOption(method: IMethodModel, hasBody: boolean): string[] {
    const isInferred =
      (method.httpMethod === HttpMethod.get && !hasBody) ||
      (method.httpMethod === HttpMethod.post && hasBody);
    return isInferred ? [] : [`-X ${method.httpMethod.toUpperCase()}`];
  }

  /** One `-H 'Name: value'` a header parameter with a scalar value; `null` is not sent. */
  private renderHeaderOptions(values: readonly IHttpSnippetValue[]): string[] {
    return values.flatMap(({ parameter, value }) =>
      parameter.location === ParameterLocation.header &&
      value.kind === TestValueKind.scalar &&
      value.value !== null
        ? [`-H ${quoteForShell(`${parameter.wireName}: ${String(value.value)}`)}`]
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
      [RequestEncoding.binary]: () => [`--data-binary ${quoteForShell(`@${uploadPath}`)}`],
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
    return ["-H 'Content-Type: application/json'", `-d ${quoteForShell(indented)}`];
  }

  /**
   * One option a multipart part: a file as `-F 'name=@/path/to/file'`; any other as
   * `--form-string`, its text, or its JSON on one line, which curl never reads as a file.
   */
  private renderParts(bodyValues: readonly IHttpSnippetValue[]): string[] | null {
    const parts = bodyValues.map(({ parameter, value }) => {
      if (value.kind === TestValueKind.file) {
        return `-F ${quoteForShell(`${parameter.wireName}=@${uploadPath}`)}`;
      }
      const text =
        value.kind === TestValueKind.scalar ? String(value.value) : renderJsonText(value);
      return text === null
        ? null
        : `--form-string ${quoteForShell(`${parameter.wireName}=${text.replace(/\n\s*/gu, '')}`)}`;
    });
    return parts.every((part): part is string => part !== null) ? parts : null;
  }
}
