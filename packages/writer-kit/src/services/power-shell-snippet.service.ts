import {
  HttpMethod,
  type IMethodModel,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';

import { renderPartText, toJsonBody, uploadPath } from '../constants/http-snippet-body.constant.js';
import { toQueryPrefix } from '../constants/http-snippet-url.constant.js';
import {
  countNesting,
  quoteForPowerShell,
  renderHashtable,
  renderPowerShellValue,
} from '../constants/power-shell-text.constant.js';
import { HttpCredentialKind } from '../enums/http-credential-kind.enum.js';
import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { IHttpCredential } from '../interfaces/i-http-credential.js';
import type { IHttpSnippetValue } from '../interfaces/i-http-snippet-value.js';
import type { IPowerShellBody } from '../interfaces/i-power-shell-body.js';
import type { IPowerShellRequest } from '../interfaces/i-power-shell-request.js';

/** The nesting `ConvertTo-Json` is asked for, unless the body nests deeper; its own default is 2. */
const jsonDepth = 10;

/** The media type a binary body is sent as when the method declares none. */
const defaultBinaryMediaType = 'application/octet-stream';

/** Sends the parts of a multipart body, which the caller has put in `$form`. */
const formParameter = '-Form $form';

/** The first line of an upload sample: Windows ships PowerShell 5.1, which has no `-Form`. */
const formVersionComment = '# Needs PowerShell 6.1 or later';

/** The methods `Invoke-RestMethod` refuses to send a body with in Windows PowerShell. */
const bodylessMethods: readonly HttpMethod[] = [HttpMethod.get, HttpMethod.head];

/**
 * Writes one request as a PowerShell `Invoke-RestMethod` call (F36, M20 task 1571).
 *
 * @remarks
 * - **Shell safety.** Every literal is single-quoted (`quoteForPowerShell`), so `$()`, a backtick,
 *   `;`, a quote or a line break in a config or spec string stays text; only a credential's variable
 *   is read, as `$env:NAME`, and only when it is a shell variable name (`resolveHttpCredentials`).
 * - **Body.** JSON from `ConvertTo-Json`, sent as UTF-8, which Windows PowerShell does not default to;
 *   multipart as `-Form`, which needs PowerShell 6.1 or later; a binary body as `-InFile`.
 * - **No form.** A GET or HEAD with a body, and two headers, parts or fields whose names differ only
 *   in case, which a hashtable cannot hold, write no snippet.
 *
 * UNCONFIRMED: the text Stainless writes; only the key `http.powershell` is known (docs-platform
 * `packages/docs-ui/src/components/sdk.tsx:91-92@5ae2b1f`).
 */
export class PowerShellSnippetService {
  /**
   * Writes the snippet.
   *
   * @param request - the request.
   * @returns the snippet, LF line ends, no trailing LF; `null` when it has no PowerShell form.
   */
  render(request: IPowerShellRequest): string | null {
    const { method, url, credentials } = request;
    const body = this.renderBody(request);
    const headers = this.listHeaders(request);
    if (body === null || hasClashingNames(headers)) {
      return null;
    }
    const verb = `${method.httpMethod.charAt(0).toUpperCase()}${method.httpMethod.slice(1)}`;
    const call = [
      `Invoke-RestMethod -Method ${verb}`,
      `-Uri ${this.renderUrl(url, credentials)}`,
      ...(headers.length === 0 ? [] : ['-Headers $headers']),
      ...body.parameters,
    ].join(' ');
    return [
      ...(body.parameters.includes(formParameter) ? [formVersionComment] : []),
      ...(headers.length === 0 ? [] : [`$headers = ${renderHashtable('@{', headers)}`]),
      ...body.statements,
      call,
    ].join('\n');
  }

  /** Writes the URL, each API key read in the query joined to it. */
  private renderUrl(url: string, credentials: readonly IHttpCredential[]): string {
    const keys = credentials.filter(({ kind }) => kind === HttpCredentialKind.query);
    if (keys.length === 0) {
      return quoteForPowerShell(url);
    }
    const reads = keys.map(({ name, variables }, index) => {
      const queryName = encodeURIComponent(name);
      const literal = index === 0 ? `${url}${toQueryPrefix(url, queryName)}` : `&${queryName}=`;
      return `${quoteForPowerShell(literal)} + ${variables.map(readVariable).join('')}`;
    });
    return `(${reads.join(' + ')})`;
  }

  /** Lists the headers, as curl sends them: the header parameters, then the credentials. */
  private listHeaders({
    values,
    credentials,
  }: IPowerShellRequest): ReadonlyArray<readonly [string, string]> {
    const parameters = values.flatMap(({ parameter, value }) =>
      parameter.location === ParameterLocation.header &&
      value.kind === TestValueKind.scalar &&
      value.value !== null
        ? [[parameter.wireName, quoteForPowerShell(String(value.value))] as const]
        : [],
    );
    return [...parameters, ...credentials.flatMap(toCredentialHeader)];
  }

  /** Writes the body by the method's encoding; `null` when it has no PowerShell form. */
  private renderBody(request: IPowerShellRequest): IPowerShellBody | null {
    const { method, values } = request;
    const bodyValues = values.filter(
      ({ parameter }) => parameter.location === ParameterLocation.body,
    );
    if (bodyValues.length === 0) {
      return { statements: [], parameters: [] };
    }
    if (bodylessMethods.includes(method.httpMethod)) {
      return null;
    }
    const bodyWriters: Readonly<Partial<Record<RequestEncoding, () => IPowerShellBody | null>>> = {
      [RequestEncoding.json]: () => this.renderJsonBody(request, bodyValues),
      [RequestEncoding.multipart]: () => this.renderForm(bodyValues),
      [RequestEncoding.binary]: () => this.renderFileBody(method),
    };
    const writeBody =
      method.requestEncoding === null ? undefined : bodyWriters[method.requestEncoding];
    return writeBody === undefined ? null : writeBody();
  }

  /** Writes a binary body, sent from its file. */
  private renderFileBody({ requestMediaType }: IMethodModel): IPowerShellBody {
    const mediaType = requestMediaType ?? defaultBinaryMediaType;
    const file = `-InFile ${quoteForPowerShell(uploadPath)}`;
    return { statements: [], parameters: [file, `-ContentType ${quoteForPowerShell(mediaType)}`] };
  }

  /** Writes a JSON body, built by `ConvertTo-Json`. */
  private renderJsonBody(
    { method }: IPowerShellRequest,
    bodyValues: readonly IHttpSnippetValue[],
  ): IPowerShellBody | null {
    const body = toJsonBody(method, bodyValues);
    const text = renderPowerShellValue(body, 0);
    // Windows PowerShell's ConvertTo-Json turns a whole body of `$null` into no text at all.
    if (text === null || text === '$null') {
      return null;
    }
    const depth = Math.max(jsonDepth, countNesting(body));
    return {
      statements: [`$body = ConvertTo-Json -Depth ${String(depth)} -InputObject (${text})`],
      parameters: ["-ContentType 'application/json; charset=utf-8'", '-Body $body'],
    };
  }

  /** Writes a multipart body, one entry a part, a file by its path. */
  private renderForm(bodyValues: readonly IHttpSnippetValue[]): IPowerShellBody | null {
    const parts = bodyValues.flatMap(({ parameter, value }) => {
      if (value.kind === TestValueKind.file) {
        const file = `Get-Item -LiteralPath ${quoteForPowerShell(uploadPath)}`;
        return [[parameter.wireName, file] as const];
      }
      const text = renderPartText(value);
      return text === null ? [] : [[parameter.wireName, quoteForPowerShell(text)] as const];
    });
    return parts.length < bodyValues.length || hasClashingNames(parts)
      ? null
      : { statements: [`$form = ${renderHashtable('@{', parts)}`], parameters: [formParameter] };
  }
}

/** Reads a credential from its environment variable. */
function readVariable(variable: string): string {
  return `$env:${variable}`;
}

/** Whether two names differ only in case, or not at all, which a hashtable refuses. */
function hasClashingNames(entries: ReadonlyArray<readonly [string, string]>): boolean {
  return new Set(entries.map(([name]) => name.toLowerCase())).size < entries.length;
}

/** Writes the header a credential is sent as; none for one in the query. */
function toCredentialHeader({
  kind,
  name,
  variables,
}: IHttpCredential): ReadonlyArray<readonly [string, string]> {
  const reads = variables.map(readVariable);
  switch (kind) {
    case HttpCredentialKind.bearer:
      return [['Authorization', `${quoteForPowerShell(`${name} `)} + ${reads.join('')}`]];
    case HttpCredentialKind.basic: {
      const bytes = `[Text.Encoding]::UTF8.GetBytes(${reads.join(" + ':' + ")})`;
      return [['Authorization', `'Basic ' + [Convert]::ToBase64String(${bytes})`]];
    }
    case HttpCredentialKind.header:
      return [[name, reads.join('')]];
    case HttpCredentialKind.query:
      return [];
  }
}
