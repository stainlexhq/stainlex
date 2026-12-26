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

/** The fields that hold a secret in any API, in a header, a query or a body: always written as `***`. */
const secretFields: readonly string[] = ['access_token', 'authorization', 'client_secret', 'refresh_token'];

/** The names whose values a line always writes as `***`, whatever the SDK's schemes. */
const alwaysRedactedNames: readonly string[] = [
  ...secretFields,
  'cookie',
  'proxy-authorization',
  'set-cookie',
];

/** A header named after a secret field, such as `X-Acme-Access-Token`. */
const secretHeaderPattern = /(?:access|refresh)[-_]token|client[-_]secret/i;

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
  const clientLevel = client.logLevel ?? 'off';
  if (levelsByVerbosity.indexOf(level) <= levelsByVerbosity.indexOf(clientLevel)) {
    client.logger[level](message, ...details);
  }
}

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

/**
 * Whether a name's value is written as `***`, the name read without case. A nested form field counts by
 * its last segment, `client_secret` of `auth[client_secret]`.
 */
const isRedacted = (name: string, redactedNames: readonly string[]): boolean => {
  const lowerName = name.toLowerCase();
  const lastSegment = /[^[\].]+(?=\]*$)/.exec(lowerName)?.[0];
  return (
    alwaysRedactedNames.includes(lowerName) ||
    (lastSegment !== undefined && secretFields.includes(lastSegment)) ||
    redactedNames.some((redactedName) => redactedName.toLowerCase() === lowerName)
  );
};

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
 * Name-value pairs as a record, each redacted value written as `***`, and each plain object or array
 * a value holds redacted the same way. A name is defined as an own entry, so `__proto__` is kept.
 */
const redactPairs = (
  pairs: Iterable<[string, unknown]>,
  redactedNames: readonly string[],
  depth = 0,
  memo: RedactionMemo = new Map(),
): Record<string, unknown> => {
  const record: Record<string, unknown> = {};
  for (const [name, value] of pairs) {
    Object.defineProperty(record, name, {
      value:
        isRedacted(name, redactedNames) ? redactedValue : redactNested(value, redactedNames, depth, memo),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return record;
};

/** A headers object or record as a record, each redacted value written as `***`. */
const redactHeaders = (
  headers: Headers | Record<string, string>,
  redactedNames: readonly string[],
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
      isRedacted(name, redactedNames) || secretHeaderPattern.test(name) ? redactedValue : value,
    ]),
  );
};

/** Whether a value is a plain object, whose own keys a call's query or JSON body is made of. */
const isPlainObject = (value: unknown): value is object =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * A value of a body or query with each redacted name inside it written as `***`. Plain objects and
 * arrays are walked, to {@link maxRedactionDepth} levels; any other value is kept as it is. It is a
 * function declaration, not a constant, because it and {@link redactPairs} call each other.
 */
function redactNested(
  value: unknown,
  redactedNames: readonly string[],
  depth: number,
  memo: RedactionMemo,
): unknown {
  if (!Array.isArray(value) && !isPlainObject(value)) {
    return value;
  }
  if (memo.has(value)) {
    return memo.get(value);
  }
  if (depth >= maxRedactionDepth) {
    return redactedValue;
  }
  memo.set(value, circularValue);
  const redacted =
    Array.isArray(value) ?
      value.map((item: unknown) => redactNested(item, redactedNames, depth + 1, memo))
    : redactPairs(Object.entries(value), redactedNames, depth + 1, memo);
  memo.set(value, redacted);
  return redacted;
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
const redactQueryString = (query: string, redactedNames: readonly string[]): string =>
  query
    .split('&')
    .map((pair) => {
      const separator = pair.indexOf('=');
      if (separator === -1) {
        return pair;
      }
      const name = pair.slice(0, separator);
      return isRedacted(decodeQueryComponent(name), redactedNames) ? `${name}=${redactedValue}` : pair;
    })
    .join('&');

/**
 * A URL with the value of each redacted query parameter written as `***`. The rest of the URL is
 * kept exactly as it was, so a log shows what was sent; a text with no query is kept too.
 *
 * @param url - the URL a request was sent to.
 * @param redactedNames - the SDK's redacted query parameter names.
 * @returns the URL to log.
 */
export const redactURL = (url: string, redactedNames: readonly string[]): string => {
  const queryStart = url.indexOf('?');
  if (queryStart === -1) {
    return url;
  }
  const fragmentStart = url.indexOf('#', queryStart);
  const queryEnd = fragmentStart === -1 ? url.length : fragmentStart;
  const query = redactQueryString(url.slice(queryStart + 1, queryEnd), redactedNames);
  return `${url.slice(0, queryStart + 1)}${query}${url.slice(queryEnd)}`;
};

/** Escapes a text for use inside a regular expression. */
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A name as a pattern that also matches it with any of its characters percent-encoded, or `+` for a space. */
const encodedNamePattern = (name: string): string =>
  Array.from(name)
    .map((character) => {
      const code = character.charCodeAt(0);
      const encoded = code < 128 ? `%${code.toString(16).padStart(2, '0')}` : encodeURIComponent(character);
      const alternatives = [character, encoded, ...(character === ' ' ? ['+'] : [])];
      return `(?:${alternatives.map(escapeRegExp).join('|')})`;
    })
    .join('');

/**
 * A free text, such as an error message, with the value after each `<name>=` of a redacted name that
 * starts the text or follows a separator, whether or not its characters are percent-encoded, written as
 * `***`, so a URL or a form quoted in it shows no credential.
 */
const redactQueryValuesInText = (text: string, redactedNames: readonly string[]): string =>
  [...secretFields, ...redactedNames].reduce(
    (redacted, name) =>
      redacted.replace(
        new RegExp(
          `((?:^|[?&#\\s".[]|%5B)${encodedNamePattern(name)}(?:\\]|%5D)*=)(?!\\*\\*\\*)[^&#\\s]*`,
          'gi',
        ),
        `$1${redactedValue}`,
      ),
    text,
  );

/** The name of a JSON field that holds a secret, up to its value, and all that follows it. */
const secretJSONPattern = new RegExp(`("(?:${secretFields.join('|')})\\\\*"\\s*:\\s*)[^]*`, 'i');

/**
 * A text body, or a message that quotes one, with each redacted name in it written as `***`: JSON is
 * walked as an object body is, and a form or a URL is read as a query is. JSON that cannot be parsed, such
 * as a cut one, is written up to its first secret.
 */
const redactText = (text: string, redactedNames: readonly string[]): string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return redactQueryValuesInText(text, redactedNames).replace(secretJSONPattern, `$1"${redactedValue}"`);
  }
  return typeof parsed === 'object' && parsed !== null ?
      JSON.stringify(redactNested(parsed, redactedNames, 0, new Map()))
    : text;
};

/** A copy of a multipart body with the value of each redacted name written as `***`. */
const redactFormData = (body: FormData, redactedNames: readonly string[]): FormData => {
  const redacted = new FormData();
  body.forEach((value, name) => {
    redacted.append(name, isRedacted(name, redactedNames) ? redactedValue : value);
  });
  return redacted;
};

/**
 * The options a line prints: without `headers`, which can carry a credential, as the OAuth2 token
 * request's `Authorization: Basic` does, and with each redacted name in the call's own `query` and in
 * an object, form or text `body` written as `***`. The options themselves are not changed.
 */
const redactOptions = (
  options: FinalRequestOptions,
  redactedNames: readonly string[],
): FinalRequestOptions => {
  const { headers: _headers, ...printed } = options;
  if (isPlainObject(printed.query)) {
    printed.query = redactPairs(Object.entries(printed.query), redactedNames);
  }
  if (printed.body instanceof URLSearchParams) {
    printed.body = redactQueryString(printed.body.toString(), redactedNames);
  } else if (printed.body instanceof FormData) {
    printed.body = redactFormData(printed.body, redactedNames);
  } else if (typeof printed.body === 'string') {
    printed.body = redactText(printed.body, redactedNames);
  } else if (isPlainObject(printed.body) || Array.isArray(printed.body)) {
    printed.body = redactNested(printed.body, redactedNames, 0, new Map());
  }
  return printed;
};

/**
 * Prepares what a debug line prints about a request or response, so no credential reaches the log.
 *
 * - The options lose their `headers`, and a redacted name in their `query` or `body` is `***`.
 * - Each header named `authorization`, `cookie` or `set-cookie`, after a secret field, or in
 *   `redactedNames`, is `***`.
 * - The fields that hold a secret in any API, such as `client_secret` and `access_token`, are redacted
 *   names everywhere.
 * - Each query parameter of the URL, or of a URL quoted in the message, named in `redactedNames` is
 *   `***`.
 * - `retryOfRequestLogID` is printed as `retryOf`, and only when it is set.
 *
 * @param details - what to print. It is changed in place.
 * @param redactedNames - the SDK's API-key header and query names, which its client writes (N5).
 * @returns `details`.
 */
export const formatRequestDetails = (
  details: RequestLogDetails,
  redactedNames: readonly string[],
): RequestLogDetails => {
  if (details.options !== undefined) {
    details.options = redactOptions(details.options, redactedNames);
  }
  if (details.headers !== undefined) {
    details.headers = redactHeaders(details.headers, redactedNames);
  }
  if (details.url !== undefined) {
    details.url = redactURL(details.url, redactedNames);
  }
  if (typeof details.message === 'string') {
    details.message = redactText(details.message, redactedNames);
  }
  const { retryOfRequestLogID } = details;
  delete details.retryOfRequestLogID;
  if (retryOfRequestLogID !== undefined) {
    details.retryOf = retryOfRequestLogID;
  }
  return details;
};

/** What every log line of one attempt of a request shares. */
export type AttemptLog = {
  client: BaseStainlexClient;
  /** The SDK's API-key header and query names, which `formatRequestDetails` redacts. */
  redactedNames: readonly string[];
  /** The attempt's own ID, `log_<n>`: not an API request ID, only to tie its lines together. */
  requestLogID: string;
  /** The ID of the call's first attempt, when this attempt is a retry. */
  retryOfRequestLogID: string | undefined;
  /** The ID a retry of this attempt names as the attempt it retries: the call's first attempt's. */
  retryLogID: string;
  /** The method, upper-case, as it is sent. */
  method: string;
  /** The URL, redacted. */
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
  redactedNames: readonly string[],
  attempt: AttemptStart,
): AttemptLog {
  loggedAttemptCount += 1;
  const requestLogID = `log_${loggedAttemptCount}`;
  const { options, url, headers, retryOfRequestLogID } = attempt;
  writeLog(
    client,
    'debug',
    `[${requestLogID}] sending request`,
    formatRequestDetails(
      { retryOfRequestLogID, method: options.method, url, options, headers },
      redactedNames,
    ),
  );
  return {
    client,
    redactedNames,
    requestLogID,
    retryOfRequestLogID,
    retryLogID: retryOfRequestLogID ?? requestLogID,
    method: options.method.toUpperCase(),
    url: redactURL(url, redactedNames),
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
  const durationMs = Date.now() - log.startTime;
  const nextStep = describeNextStep(retriesRemaining, true);
  const cause = isTimeout ? 'timed out' : 'connection failed';
  writeLog(
    log.client,
    'info',
    `[${log.requestLogID}] ${log.method} ${log.url}: no response (${cause}) after ${durationMs}ms, ${nextStep}`,
  );
  writeLog(
    log.client,
    'debug',
    `[${log.requestLogID}] no response, ${nextStep}`,
    formatRequestDetails(
      {
        retryOfRequestLogID: log.retryOfRequestLogID,
        url: log.url,
        durationMs,
        message: failure.message,
      },
      log.redactedNames,
    ),
  );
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
  const durationMs = Date.now() - log.startTime;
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
    `[${labels.join(', ')}] ${log.method} ${log.url}: ${response.status} after ${durationMs}ms${outcome}`,
  );
  writeLog(
    log.client,
    'debug',
    `[${log.requestLogID}] response ${response.status}${outcome}`,
    formatRequestDetails(
      {
        retryOfRequestLogID: log.retryOfRequestLogID,
        url: response.url === '' ? log.url : response.url,
        status: response.status,
        headers: response.headers,
        ...(message === undefined ? {} : { message }),
        durationMs,
      },
      log.redactedNames,
    ),
  );
}
