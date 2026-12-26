import type { BaseStainlexClient } from '../../client';
import { requestIDHeader } from '../headers';
import type { FinalRequestOptions } from '../request-options';

/** One method of a {@link Logger}: a message, then any values worth printing beside it. */
type LogFn = (message: string, ...rest: unknown[]) => void;

/**
 * Where the client writes its log lines: `console`, unless the `logger` option gives another object
 * with the same four methods.
 */
export type Logger = {
  error: LogFn;
  warn: LogFn;
  info: LogFn;
  debug: LogFn;
};

/**
 * How much the client logs: nothing (`off`), or every line at this level and the levels before it in
 * this list. The five names are the reference SDK's `LogLevel` (AN-M2a row 9), which users already
 * set in `<PREFIX>_LOG`.
 */
export type LogLevel = 'off' | 'error' | 'warn' | 'info' | 'debug';

/** The level a line is written at: every level but `off`. */
export type LineLevel = Exclude<LogLevel, 'off'>;

/** The levels from quietest to loudest. A client writes a line when the line's level is no later. */
const levelsByVerbosity: readonly LogLevel[] = ['off', 'error', 'warn', 'info', 'debug'];

/**
 * The end of the name of a field that holds a secret in any API, such as `access_token`,
 * `oauthAccessToken` or `auth[client-secret]`: its value is always written as `***`.
 */
const secretNamePattern = /(?:access[_-]?token|client[_-]?secret|refresh[_-]?token)\]*(?:\[[0-9]*\])*$/i;

/** The end of a name that is `authorization`, after a separator or a change of case. */
const authorizationNamePatterns: readonly RegExp[] = [
  /(?:^|[^a-z0-9])authorization\]*(?:\[[0-9]*\])*$/i,
  /(?:Authorization|[a-z0-9]AUTHORIZATION)\]*(?:\[[0-9]*\])*$/,
];

/** The other headers whose values a line always writes as `***`, whatever the SDK's schemes. */
const cookieHeaderNames: readonly string[] = ['cookie', 'set-cookie'];

/** A header named after a secret field, such as `X-Acme-Access-Token`. */
const secretHeaderPattern = /(?:access|refresh)[_-]?token|client[_-]?secret|authorization$/i;

/** What a redacted value is written as. */
const redactedValue = '***';

/** Whether a text is one of the five levels. */
const isLogLevel = (value: string): value is LogLevel => levelsByVerbosity.some((level) => level === value);

/**
 * Reads a log level from one source: the `logLevel` option or the log environment variable.
 *
 * @param value - the source's value; `undefined` or empty when the source gives none.
 * @param sourceName - how the warning names the source, such as `ClientOptions.logLevel`.
 * @param client - the client, whose logger the warning goes to.
 * @returns the level; or `undefined` when the source gives none, or gives a text that is not a level,
 *   which is warned about, in the reference SDK's words (its `tests/index.test.ts` pins them), and
 *   ignored.
 */
export const readLogLevel = (
  value: string | undefined,
  sourceName: string,
  client: BaseStainlexClient,
): LogLevel | undefined => {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (isLogLevel(value)) {
    return value;
  }
  writeLog(
    client,
    'warn',
    `${sourceName} was set to ${JSON.stringify(value)}, expected one of ${JSON.stringify(levelsByVerbosity)}`,
  );
  return undefined;
};

/** Whether the client's log level lets a line at a level through. */
const isWritten = (client: BaseStainlexClient, level: LineLevel): boolean =>
  levelsByVerbosity.indexOf(level) <= levelsByVerbosity.indexOf(client.logLevel ?? 'off');

/**
 * Writes one line to the client's logger, when the client's log level lets a line at `level`
 * through. The logger's own method is called, with the logger as `this`.
 *
 * @param client - the client, whose `logger` and `logLevel` are read at each line.
 * @param level - the line's level.
 * @param message - the line.
 * @param details - values printed beside it, already redacted.
 */
export function writeLog(
  client: BaseStainlexClient,
  level: LineLevel,
  message: string,
  ...details: unknown[]
): void {
  if (isWritten(client, level)) {
    client.logger[level](message, ...details);
  }
}

/** The names an SDK sends its API keys under, whose values a line writes as `***`. */
export type RedactedLogNames = {
  /** Header names. */
  headers: readonly string[];
  /** Query parameter names, which are redacted in every address, form and body. */
  queries: readonly string[];
};

/** What a debug line prints about a request or a response, after `formatRequestDetails`. */
export type RequestLogDetails = {
  options?: FinalRequestOptions | undefined;
  headers?: Headers | Record<string, string> | undefined;
  retryOfRequestLogID?: string | undefined;
  retryOf?: string | undefined;
  url?: string | undefined;
  status?: number | undefined;
  method?: string | undefined;
  durationMs?: number | undefined;
  message?: unknown;
};

/** Whether a name is `authorization`, whose value in a body is a secret only when it is a text. */
const isAuthorizationName = (name: string): boolean =>
  authorizationNamePatterns.some((pattern) => pattern.test(name));

/** The last segment of a nested form field, `client_secret` of `auth[client_secret]` or `auth.client_secret`. */
const toLastSegment = (name: string): string => {
  let end = name.length;
  while (name.charAt(end - 1) === ']') {
    end -= 1;
  }
  const nested = name.slice(0, end);
  return nested.slice(Math.max(nested.lastIndexOf('['), nested.lastIndexOf('.')) + 1);
};

/**
 * Whether the value of a query parameter or a field is written as `***`, the name read without case. A
 * nested form field counts by its last segment too.
 */
const isRedacted = (name: string, queryNames: readonly string[]): boolean => {
  if (secretNamePattern.test(name) || isAuthorizationName(name)) {
    return true;
  }
  const lowerName = name.toLowerCase();
  const lastSegment = toLastSegment(lowerName);
  return queryNames
    .map((queryName) => queryName.toLowerCase())
    .some((queryName) => queryName === lowerName || queryName === lastSegment);
};

/** Whether a header's value is written as `***`. */
const isRedactedHeader = (name: string, headerNames: readonly string[]): boolean =>
  secretHeaderPattern.test(name) ||
  [...cookieHeaderNames, ...headerNames].some(
    (headerName) => headerName.toLowerCase() === name.toLowerCase(),
  );

/** Whether a value is a text, or a list that holds one. */
const holdsText = (value: unknown): boolean =>
  typeof value === 'string' || (Array.isArray(value) && value.some((item) => typeof item === 'string'));

/**
 * Whether a field of a body is written as `***`. An `authorization` that is an object, a list of them, a
 * number or a boolean is no credential, such as the authorization of a card payment: it is walked.
 */
const isRedactedField = (name: string, value: unknown, queryNames: readonly string[]): boolean =>
  isRedacted(name, queryNames) && (!isAuthorizationName(name) || holdsText(value));

/**
 * How many levels of objects and arrays a body or query is walked. Whatever lies deeper is written as
 * `***` whole, for a credential that deep must not reach the log.
 */
const maxRedactionDepth = 8;

/**
 * What the walk has made of each object or array it entered, so a shared reference is walked once and
 * a reference back to one still being walked (a cycle) is written as `[Circular]`. The cost of a walk
 * is then the number of distinct objects, never the number of paths to them.
 */
type RedactionMemo = Map<object, unknown>;

/** What a reference back to an object still being walked is printed as. */
const circularValue = '[Circular]';

/**
 * Name-value pairs as a record, each redacted value written as `***`, and any other value redacted by
 * {@link redactNested}. A name is defined as an own entry, so `__proto__` is kept.
 */
const redactPairs = (
  pairs: Iterable<[string, unknown]>,
  queryNames: readonly string[],
  depth: number,
  memo: RedactionMemo,
): Record<string, unknown> => {
  const record: Record<string, unknown> = {};
  for (const [name, value] of pairs) {
    Object.defineProperty(record, name, {
      value:
        isRedactedField(name, value, queryNames) ? redactedValue : (
          redactNested(value, queryNames, depth, memo)
        ),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return record;
};

/** A headers object or record as a record, each redacted value written as `***`, and the others as texts. */
const redactHeaders = (
  headers: Headers | Record<string, string>,
  redactedNames: RedactedLogNames,
): Record<string, string> => {
  const pairs: Array<[string, string]> = [];
  if (headers instanceof Headers) {
    headers.forEach((value, name) => pairs.push([name, value]));
  } else {
    pairs.push(...Object.entries(headers));
  }
  return Object.fromEntries(
    pairs.map(([name, value]) => [
      name,
      isRedactedHeader(name, redactedNames.headers) ? redactedValue : (
        redactText(value, redactedNames.queries)
      ),
    ]),
  );
};

/** An object that says itself what JSON is made of it. */
type JSONSource = { toJSON: () => unknown };

/** Whether an object has a `toJSON` method, which `JSON.stringify` calls. */
const isJSONSource = (value: object): value is JSONSource =>
  'toJSON' in value && typeof value.toJSON === 'function';

/** Whether a value is printed as it is: no object, or a date, a file, bytes or a stream. */
const isOpaque = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  value instanceof Date ||
  value instanceof Blob ||
  value instanceof ArrayBuffer ||
  ArrayBuffer.isView(value) ||
  value instanceof ReadableStream ||
  Symbol.asyncIterator in value;

/**
 * A body or query, or a value inside one, with each redacted name in it written as `***`. A text is read by
 * {@link redactText}, and a form by its fields. Arrays and objects of any class are walked as
 * `JSON.stringify` walks them, to {@link maxRedactionDepth} levels. A value of {@link isOpaque} is kept. It
 * is a function declaration, not a constant, because it and {@link redactPairs} call each other.
 */
function redactNested(
  value: unknown,
  queryNames: readonly string[],
  depth: number,
  memo: RedactionMemo,
): unknown {
  if (typeof value === 'string') {
    return redactText(value, queryNames);
  }
  if (value instanceof URLSearchParams) {
    return redactQueryString(value.toString(), queryNames);
  }
  if (value instanceof FormData) {
    return redactFormData(value, queryNames);
  }
  if (typeof value !== 'object' || value === null || isOpaque(value)) {
    return value;
  }
  if (memo.has(value)) {
    return memo.get(value);
  }
  if (depth >= maxRedactionDepth) {
    return redactedValue;
  }
  memo.set(value, circularValue);
  const redacted = redactObject(value, queryNames, depth, memo);
  memo.set(value, redacted);
  return redacted;
}

/** An array or object that {@link redactNested} walks, as `JSON.stringify` sends it: it calls `toJSON` once. */
function redactObject(
  value: object,
  queryNames: readonly string[],
  depth: number,
  memo: RedactionMemo,
): unknown {
  const sent = isJSONSource(value) ? value.toJSON() : value;
  if (typeof sent !== 'object' || sent === null || isOpaque(sent)) {
    return redactNested(sent, queryNames, depth, memo);
  }
  if (Array.isArray(sent)) {
    return sent.map((item: unknown) => redactNested(item, queryNames, depth + 1, memo));
  }
  return redactPairs(Object.entries(sent), queryNames, depth + 1, memo);
}

/** Decodes one query-string component, or gives it back as it is when it is not valid encoding. */
const decodeQueryComponent = (component: string): string => {
  try {
    return decodeURIComponent(component.replace(/\+/g, ' '));
  } catch {
    return component;
  }
};

/** A query string (without `?`) with each redacted parameter's value written as `***`. */
const redactQueryString = (query: string, queryNames: readonly string[]): string =>
  query
    .split('&')
    .map((pair) => {
      const separator = pair.indexOf('=');
      if (separator === -1) {
        return pair;
      }
      const name = pair.slice(0, separator);
      return isRedacted(decodeQueryComponent(name), queryNames) ? `${name}=${redactedValue}` : pair;
    })
    .join('&');

/** The user part of an address, which can hold a password. */
const userInfoPattern = /:\/\/[^/?#\s"\\]*@/g;

/** An `Authorization` header quoted in a text, up to its value, and the value. */
const authorizationLinePattern = /((?:^|[^a-z0-9/])authorization[ \t]*:[ \t]*)[^\s][^\r\n]*/gi;

/**
 * The name of a parameter of a form or an address in a text, up to its value. The `&` before it can be
 * written as in HTML, as `&amp;`, or as in JSON, as `\u0026`.
 */
const parameterPattern = /(?:^|[?#\s"']|(?:&|\\u0026)(?:amp;)?)([^=&?#\s"'\\]+)=/g;

/** The value of such a parameter. */
const parameterValuePattern = /(?:(?!\\u0026)[^&\s"])*/y;

/** The name of a JSON field in a text, up to its value. */
const jsonFieldPattern = /"([^"\\]*)\\*"\s*:\s*/g;

/** A text with the value of each redacted parameter of a form or an address in it written as `***`. */
const redactParameters = (text: string, queryNames: readonly string[]): string => {
  let redacted = '';
  let shownEnd = 0;
  for (const match of text.matchAll(parameterPattern)) {
    const [prefix, name = ''] = match;
    if (match.index < shownEnd || !isRedacted(decodeQueryComponent(name), queryNames)) {
      continue;
    }
    const valueStart = match.index + prefix.length;
    redacted += text.slice(shownEnd, valueStart) + redactedValue;
    parameterValuePattern.lastIndex = valueStart;
    shownEnd = valueStart + (parameterValuePattern.exec(text)?.[0].length ?? 0);
  }
  return redacted + text.slice(shownEnd);
};

/**
 * A URL with the value of each redacted parameter of its query or fragment written as `***`, and without
 * its user part. The rest of the URL is kept exactly as it was, so a log shows what was sent; a text with
 * no query is kept too.
 *
 * @param url - the URL a request was sent to.
 * @param queryNames - the query parameter names the SDK sends its API keys under.
 * @returns the URL to log.
 */
export const redactURL = (url: string, queryNames: readonly string[]): string =>
  url
    .replace(userInfoPattern, '://')
    .split('#')
    .map((part) => {
      const queryStart = part.indexOf('?') + 1;
      const query = redactQueryString(part.slice(queryStart), queryNames);
      return redactParameters(`${part.slice(0, queryStart)}${query}`, queryNames);
    })
    .join('#');

/** JSON that cannot be parsed, such as a cut one, up to its first secret. */
const cutAtSecretField = (text: string, queryNames: readonly string[]): string => {
  for (const match of text.matchAll(jsonFieldPattern)) {
    const [field, name = ''] = match;
    const valueStart = match.index + field.length;
    const mayHoldText = ['"', '\\', '['].includes(text.charAt(valueStart));
    if (isRedacted(name, queryNames) && (!isAuthorizationName(name) || mayHoldText)) {
      return `${text.slice(0, valueStart)}"${redactedValue}"`;
    }
  }
  return text;
};

/** A text that is not JSON, without the credentials of each address, form, header or cut JSON it quotes. */
const redactPlainText = (text: string, queryNames: readonly string[]): string =>
  cutAtSecretField(
    redactParameters(
      text.replace(userInfoPattern, '://').replace(authorizationLinePattern, `$1${redactedValue}`),
      queryNames,
    ),
    queryNames,
  );

/**
 * A text body, a header's value, or a message that quotes one, with each redacted name in it written as
 * `***`: JSON is walked as an object body is, and any other text is read by {@link redactPlainText}. JSON
 * that holds no credential is kept as it was written.
 */
function redactText(text: string, queryNames: readonly string[]): string {
  const plain = redactPlainText(text, queryNames);
  if (!/^\s*[[{]/.test(text)) {
    return plain;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    const redacted = JSON.stringify(redactNested(parsed, queryNames, 0, new Map()));
    return plain === text && redacted === JSON.stringify(parsed) ? text : redacted;
  } catch {
    return plain;
  }
}

/** A copy of a multipart body with the value of each redacted name written as `***`, and its texts read. */
function redactFormData(body: FormData, queryNames: readonly string[]): FormData {
  const redacted = new FormData();
  body.forEach((value, name) => {
    const shown = typeof value === 'string' ? redactText(value, queryNames) : value;
    redacted.append(name, isRedacted(name, queryNames) ? redactedValue : shown);
  });
  return redacted;
}

/**
 * The options a line prints: without `headers`, which can carry a credential, as the OAuth2 token
 * request's `Authorization: Basic` does, and with each redacted name in the call's own `path`, `query` and
 * `body` written as `***`. The options themselves are not changed.
 */
const redactOptions = (options: FinalRequestOptions, queryNames: readonly string[]): FinalRequestOptions => {
  const { headers: _headers, ...printed } = options;
  printed.path = redactURL(printed.path, queryNames);
  if (printed.query !== undefined) {
    printed.query = redactNested(printed.query, queryNames, 0, new Map()) as FinalRequestOptions['query'];
  }
  if (printed.body !== undefined) {
    printed.body = redactNested(printed.body, queryNames, 0, new Map());
  }
  return printed;
};

/**
 * Prepares what a debug line prints about a request or response, so no credential reaches the log.
 *
 * - The options lose their `headers`, and a redacted name in their `path`, `query` or `body` is `***`.
 * - Each header named `authorization`, `cookie` or `set-cookie`, after a secret field, or in
 *   `redactedNames.headers`, is `***`. The value of any other header is read as a text.
 * - The fields that hold a secret in any API, such as `client_secret` and `access_token`, are redacted
 *   names everywhere.
 * - So are the names in `redactedNames.queries`, because a server may send the request's query back. A body
 *   field that only shares its name with such a query parameter is `***` too.
 * - `retryOfRequestLogID` is printed as `retryOf`, and only when it is set.
 *
 * @param details - what to print. It is changed in place.
 * @param redactedNames - the SDK's API-key header and query names, which its client writes (N5).
 * @returns `details`.
 */
export const formatRequestDetails = (
  details: RequestLogDetails,
  redactedNames: RedactedLogNames,
): RequestLogDetails => {
  if (details.options !== undefined) {
    details.options = redactOptions(details.options, redactedNames.queries);
  }
  if (details.headers !== undefined) {
    details.headers = redactHeaders(details.headers, redactedNames);
  }
  if (details.url !== undefined) {
    details.url = redactURL(details.url, redactedNames.queries);
  }
  if (typeof details.message === 'string') {
    details.message = redactText(details.message, redactedNames.queries);
  }
  const { retryOfRequestLogID } = details;
  delete details.retryOfRequestLogID;
  if (retryOfRequestLogID !== undefined) {
    details.retryOf = retryOfRequestLogID;
  }
  return details;
};

/**
 * Writes one debug line with what it prints about a request or response, redacted. Nothing of it is read
 * when the client's log level does not let the line through.
 *
 * @param client - the client.
 * @param message - the line.
 * @param details - what to print beside it, as `formatRequestDetails` takes it.
 * @param redactedNames - the SDK's API-key header and query names.
 */
export function writeRequestDetails(
  client: BaseStainlexClient,
  message: string,
  details: RequestLogDetails,
  redactedNames: RedactedLogNames,
): void {
  if (isWritten(client, 'debug')) {
    writeLog(client, 'debug', message, formatRequestDetails(details, redactedNames));
  }
}

/** What every log line of one attempt of a request shares. */
export type AttemptLog = {
  client: BaseStainlexClient;
  /** The SDK's API-key header and query names, which `formatRequestDetails` redacts. */
  redactedNames: RedactedLogNames;
  /** The attempt's own ID, `log_<n>`: not an API request ID, only to tie its lines together. */
  requestLogID: string;
  /** The ID of the call's first attempt, when this attempt is a retry. */
  retryOfRequestLogID: string | undefined;
  /** The ID a retry of this attempt names as the attempt it retries: the call's first attempt's. */
  retryLogID: string;
  /** The method, upper-case, as it is sent. */
  method: string;
  /** The URL, as it is sent. A line redacts it. */
  url: string;
  /** When the attempt was sent, in milliseconds since the epoch. */
  startTime: number;
};

/** What `logAttemptStart` needs of the attempt. */
export type AttemptStart = {
  options: FinalRequestOptions;
  url: string;
  headers: Headers;
  retryOfRequestLogID: string | undefined;
};

/** How many attempts this runtime has logged, which numbers the next attempt's ID. */
let loggedAttemptCount = 0;

/**
 * Starts the log of one attempt: numbers it, and writes the debug line `[<id>] sending request`
 * (the reference SDK's wording, which the conformance scenario `f18-acceptance-4` pins), with the
 * method, URL, options and built headers, redacted.
 *
 * @param client - the client.
 * @param redactedNames - the SDK's API-key header and query names.
 * @param attempt - the attempt's options, URL and headers, and the call's first attempt's ID.
 * @returns what the attempt's later lines share.
 */
export function logAttemptStart(
  client: BaseStainlexClient,
  redactedNames: RedactedLogNames,
  attempt: AttemptStart,
): AttemptLog {
  loggedAttemptCount += 1;
  const requestLogID = `log_${loggedAttemptCount}`;
  const { options, url, headers, retryOfRequestLogID } = attempt;
  writeRequestDetails(
    client,
    `[${requestLogID}] sending request`,
    { retryOfRequestLogID, method: options.method, url, options, headers },
    redactedNames,
  );
  return {
    client,
    redactedNames,
    requestLogID,
    retryOfRequestLogID,
    retryLogID: retryOfRequestLogID ?? requestLogID,
    method: options.method.toUpperCase(),
    url,
    startTime: Date.now(),
  };
}

/** What follows an attempt: another attempt, or the error the call ends in, and why. */
const describeNextStep = (retriesRemaining: number, isRetryable: boolean): string => {
  if (!isRetryable) {
    return 'giving up (not retryable)';
  }
  return retriesRemaining > 0 ? `retrying (${retriesRemaining} left)` : 'giving up (no retries left)';
};

/**
 * Writes the lines of an attempt that got no response: an info line saying whether it timed out or
 * could not connect and what follows, and a debug line with its URL, duration and error message.
 *
 * @param log - the attempt's log.
 * @param failure - why it got no response.
 * @param isTimeout - whether it timed out.
 * @param retriesRemaining - how many retries remain; `0` means none follows.
 */
export function logConnectionFailure(
  log: AttemptLog,
  failure: Error,
  isTimeout: boolean,
  retriesRemaining: number,
): void {
  if (!isWritten(log.client, 'info')) {
    return;
  }
  const durationMs = Date.now() - log.startTime;
  const url = redactURL(log.url, log.redactedNames.queries);
  const nextStep = describeNextStep(retriesRemaining, true);
  const cause = isTimeout ? 'timed out' : 'connection failed';
  writeLog(
    log.client,
    'info',
    `[${log.requestLogID}] ${log.method} ${url}: no response (${cause}) after ${durationMs}ms, ${nextStep}`,
  );
  if (isWritten(log.client, 'debug')) {
    writeRequestDetails(
      log.client,
      `[${log.requestLogID}] no response, ${nextStep}`,
      { retryOfRequestLogID: log.retryOfRequestLogID, url, durationMs, message: failure.message },
      log.redactedNames,
    );
  }
}

/** Writes the lines of a response that succeeded. */
export function logResponse(log: AttemptLog, response: Response): void {
  writeResponseLines(log, response, undefined, undefined);
}

/** Writes the lines of a failed response that is retried, with the retries remaining. */
export function logRetriedResponse(log: AttemptLog, response: Response, retriesRemaining: number): void {
  writeResponseLines(log, response, describeNextStep(retriesRemaining, true), undefined);
}

/**
 * Writes the lines of a failed response that is thrown: whether it could have been retried, and the
 * body text when it is not JSON, redacted like a message.
 */
export function logFailedResponse(
  log: AttemptLog,
  response: Response,
  isRetryable: boolean,
  message: string | undefined,
): void {
  writeResponseLines(log, response, describeNextStep(0, isRetryable), message);
}

/**
 * Writes the two lines of a response.
 *
 * - Info: `[<id>, retry of <id>, x-request-id <id>] <METHOD> <url>: <status> after <ms>ms`, then
 *   `, <next step>` for a failed response.
 * - Debug: `[<id>] response <status>`, then `, <next step>`, with the URL, status, headers and
 *   duration, redacted.
 */
function writeResponseLines(
  log: AttemptLog,
  response: Response,
  nextStep: string | undefined,
  message: string | undefined,
): void {
  if (!isWritten(log.client, 'info')) {
    return;
  }
  const durationMs = Date.now() - log.startTime;
  const url = redactURL(log.url, log.redactedNames.queries);
  const requestID = response.headers.get(requestIDHeader);
  const labels = [
    log.requestLogID,
    ...(log.retryOfRequestLogID === undefined ? [] : [`retry of ${log.retryOfRequestLogID}`]),
    ...(requestID === null ? [] : [`${requestIDHeader} ${requestID}`]),
  ];
  const outcome = nextStep === undefined ? '' : `, ${nextStep}`;
  writeLog(
    log.client,
    'info',
    `[${labels.join(', ')}] ${log.method} ${url}: ${response.status} after ${durationMs}ms${outcome}`,
  );
  writeRequestDetails(
    log.client,
    `[${log.requestLogID}] response ${response.status}${outcome}`,
    {
      retryOfRequestLogID: log.retryOfRequestLogID,
      url: response.url === '' ? url : response.url,
      status: response.status,
      headers: response.headers,
      ...(message === undefined ? {} : { message }),
      durationMs,
    },
    log.redactedNames,
  );
}
