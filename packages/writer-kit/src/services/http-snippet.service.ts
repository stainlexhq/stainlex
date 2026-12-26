import {
  HttpMethod,
  type IMethodModel,
  type ISdkModel,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';

import { renderCurlCredentials } from '../constants/curl-credentials.constant.js';
import { resolveHttpCredentials } from '../constants/http-credentials.constant.js';
import { renderPartText, toJsonBody, uploadPath } from '../constants/http-snippet-body.constant.js';
import { buildSnippetUrl, toQueryPrefix } from '../constants/http-snippet-url.constant.js';
import { renderJsonText } from '../constants/json-text.constant.js';
import { quoteForShell } from '../constants/shell-quote.constant.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { ICurlCredentials } from '../interfaces/i-curl-credentials.js';
import type { ICurlQueryCredential } from '../interfaces/i-curl-query-credential.js';
import type { ICurlSnippetOutcome } from '../interfaces/i-curl-snippet-outcome.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import type { HttpSnippetValueService } from './http-snippet-value.service.js';
import type { PowerShellSnippetService } from './power-shell-snippet.service.js';

/** What separates a curl snippet's options: a line continuation, then four spaces. */
const optionSeparator = ' \\\n    ';

/** The indentation of a JSON body's lines after its first, under the opening `-d '`. */
const bodyIndent = '        ';

/** The characters curl reads as a URL glob (`{a,b}`, `[1-3]`), which `-g` turns off. */
const curlGlobPattern = /[{}[\]]/u;

/**
 * Writes one method's HTTP snippets, target-neutral (F36, D173, E-10): curl, for SDKJSON's
 * `snippets['http.curl']`, and PowerShell, for `snippets['http.powershell']`. The remarks are curl's;
 * `PowerShellSnippetService` has its own.
 *
 * @remarks
 * - **Shell safety.** Every literal piece is single-quoted (`quoteForShell`); only a credential's
 *   variable sits in double quotes, and only when it is a shell variable name (`resolveHttpCredentials`),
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
   * @param httpSnippetValueService - finds the values a snippet sends.
   * @param powerShellSnippetService - writes the PowerShell form.
   */
  constructor(
    private readonly httpSnippetValueService: HttpSnippetValueService,
    private readonly powerShellSnippetService: PowerShellSnippetService,
  ) {}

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
    const { credentials, warnings } = resolveHttpCredentials(model, located);
    if (warnings.length > 0) {
      return { snippet: null, warnings };
    }
    const values = this.httpSnippetValueService.resolveValues(model, located);
    const snippet =
      values === null
        ? null
        : this.assembleCurl(
            environment.baseUrl,
            method,
            values,
            renderCurlCredentials(credentials),
          );
    return { snippet, warnings: [] };
  }

  /**
   * Writes a method's PowerShell snippet, for SDKJSON's `snippets['http.powershell']` (M20 task 1571):
   * the values and credentials curl sends, as `Invoke-RestMethod` takes them.
   *
   * @param model - the SDK model.
   * @param located - the method and the resources that reach it.
   * @returns the snippet, LF line ends, no trailing LF; `null` when curl writes none
   *   (`renderCurlSnippet` says why), or when the request has no PowerShell form
   *   (`PowerShellSnippetService`).
   */
  renderPowerShell(model: ISdkModel, located: ILocatedResourceMethod): string | null {
    const environment = model.client.environments[0];
    const { method } = located;
    if (environment === undefined || !method.isDocumented) {
      return null;
    }
    const { credentials, warnings } = resolveHttpCredentials(model, located);
    const values = this.httpSnippetValueService.resolveValues(model, located);
    const url = values === null ? null : buildSnippetUrl(environment.baseUrl, method.path, values);
    return values === null || url === null || warnings.length > 0
      ? null
      : this.powerShellSnippetService.render({ method, url, values, credentials });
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
    const url = buildSnippetUrl(baseUrl, method.path, values);
    if (bodyLines === null || url === null) {
      return null;
    }
    const optionLines = [...this.renderHeaderOptions(values), ...credentials.optionLines];
    return this.joinOptions(
      this.quoteUrl(url, credentials.queryPairs),
      method,
      optionLines,
      bodyLines,
    );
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
   * Writes the URL, always quoted: single-quoted, each API key read in the query appended as
   * `'&name='"$VAR"`, so the variable alone expands.
   */
  private quoteUrl(url: string, credentials: readonly ICurlQueryCredential[]): string {
    const reads = credentials.map(({ name, read }, index) => {
      const prefix = index === 0 ? toQueryPrefix(url, name) : `&${name}=`;
      return `${quoteForShell(prefix)}${read}`;
    });
    return `${quoteForShell(url)}${reads.join('')}`;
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
    const text = renderJsonText(toJsonBody(method, bodyValues));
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
      const text = renderPartText(value);
      return text === null
        ? null
        : `--form-string ${quoteForShell(`${parameter.wireName}=${text}`)}`;
    });
    return parts.every((part): part is string => part !== null) ? parts : null;
  }
}
