import * as Errors from './core/error';
import { APIPromise } from './core/api-promise';
// @stainlex-slot paginationImport
import { PagePromise, type AbstractPage } from './core/pagination';
// @stainlex-slot-end
import type { Fetch, RequestInfo } from './internal/builtin-types';
import { castToError, isAbortError } from './internal/errors';
import { buildHeaders, type HeadersLike, type NullableHeaders } from './internal/headers';
import type { APIResponseProps } from './internal/parse';
import type { FinalRequestOptions, RequestOptions } from './internal/request-options';
import type {
  EncodedBody,
  FinalizedRequestInit,
  HTTPMethod,
  MergedRequestInit,
  PromiseOrValue,
} from './internal/types';
import { ReadableStreamFrom } from './internal/shims';
import { toFile } from './internal/to-file';
import { isAsyncIterable, isBlobShaped, isResponseShaped } from './internal/uploads';
import { readEnv } from './internal/utils/env';
import {
  logAttemptStart,
  logConnectionFailure,
  logFailedResponse,
  logResponse,
  logRetriedResponse,
  readLogLevel,
  type Logger,
  type LogLevel,
  type RedactedLogNames,
} from './internal/utils/log';
export type { Logger, LogLevel } from './internal/utils/log';
import { queryFormat, stringifyQuery } from './internal/utils/query';
import { sleep } from './internal/utils/sleep';
import { uuid4 } from './internal/utils/uuid';
import { isAbsoluteURL, isEmptyObj, safeJSON } from './internal/utils/values';
import { VERSION } from './version';
// @stainlex-slot clientImports
import type * as Pagination from './core/pagination';
import { getPlatformHeaders, isRunningInBrowser } from './internal/detect-platform';
import { ClientCredentialsTokenManager } from './internal/oauth';
// @stainlex-slot-end

// @stainlex-slot environments
const environments = {
  production: 'https://api.example.invalid',
};

type Environment = keyof typeof environments;
// @stainlex-slot-end

export interface ClientOptions {
  // @stainlex-slot clientOptions
  /**
   * Defaults to process.env['STAINLEX_API_KEY'].
   */
  apiKey?: string | null | undefined;

  /**
   * Defaults to process.env['STAINLEX_BEARER_TOKEN'].
   */
  bearerToken?: string | null | undefined;

  /**
   * Defaults to process.env['STAINLEX_CLIENT_ID'].
   */
  clientId?: string | null | undefined;

  /**
   * Defaults to process.env['STAINLEX_CLIENT_SECRET'].
   */
  clientSecret?: string | null | undefined;

  /**
   * Which named environment to send requests to. The first is the default.
   */
  environment?: Environment | undefined;

  /**
   * A base URL to use instead of the environment's. It cannot be combined with `environment`.
   *
   * Defaults to process.env['STAINLEX_BASE_URL'].
   */
  baseURL?: string | null | undefined;

  /**
   * Lets the client be constructed in a browser-like environment, where every user of the page
   * can read the credentials it sends. Set it only when you accept that risk.
   *
   * @default false
   */
  dangerouslyAllowBrowser?: boolean | undefined;
  // @stainlex-slot-end

  /**
   * The time limit on each attempt of a request, in milliseconds.
   *
   * A timed-out attempt is retried, so a whole call can take several times this long.
   *
   * @unit milliseconds
   */
  timeout?: number | undefined;

  /**
   * Extra `RequestInit` options passed to every `fetch` call, such as `keepalive`, or a runtime's
   * own, such as a proxy agent. A call's own `fetchOptions` are laid over them.
   */
  fetchOptions?: MergedRequestInit | undefined;

  /**
   * The `fetch` function requests are sent with. If not given, the global `fetch` is used.
   */
  fetch?: Fetch | undefined;

  // @stainlex-slot maxRetriesDoc
  /**
   * How many times a request is retried after a transient failure: a lost connection, a
   * timeout, or a 408, 409, 429 or 5xx response.
   *
   * @default 2
   */
  // @stainlex-slot-end
  maxRetries?: number | undefined;

  /**
   * Headers sent with every request, after the client's own and its credentials.
   *
   * A request removes one by setting it to `null` in its own `headers`.
   */
  defaultHeaders?: HeadersLike | undefined;

  /**
   * Query parameters sent with every request.
   *
   * A request removes one by setting it to `undefined` in its own `query`.
   */
  defaultQuery?: Record<string, string | undefined> | undefined;

  /**
   * How much the client logs: `off`, `error`, `warn`, `info` or `debug`.
   *
   * Defaults to the SDK's `_LOG` environment variable, named with the prefix of its `_BASE_URL`
   * variable, or `'warn'` when that is not set. A value that is not a level is warned about and
   * ignored.
   *
   * No line holds a credential: a value that may be one is written as `***`. That includes a field of a body
   * that shares its name with a query parameter the SDK sends an API key in.
   */
  logLevel?: LogLevel | undefined;

  /**
   * Where the client writes its log lines. Each value of `Authorization`, a cookie or an API key is
   * written as `***`.
   *
   * Defaults to `globalThis.console`.
   */
  logger?: Logger | undefined;
}

/**
 * Whether a request body is one `fetch` sends as it is: a form, a `Blob` or `File`, raw bytes, or a
 * stream. A string is decided separately, by the call's `Content-Type`.
 */
const isRawBody = (body: unknown): body is NonNullable<RequestInit['body']> =>
  body instanceof FormData ||
  body instanceof URLSearchParams ||
  body instanceof Blob ||
  body instanceof ArrayBuffer ||
  ArrayBuffer.isView(body) ||
  body instanceof ReadableStream;

/**
 * Whether a request body is streamed from its items: an async iterable, or an iterator (an iterable
 * with its own `next`, such as a generator). An array is iterable too, but is sent as JSON.
 */
const isIteratedBody = (body: unknown): body is Iterable<Uint8Array> | AsyncIterable<Uint8Array> =>
  typeof body === 'object' &&
  body !== null &&
  (Symbol.asyncIterator in body ||
    (Symbol.iterator in body && 'next' in body && typeof body.next === 'function'));

/**
 * Reads a binary body that `fetch` cannot send as it is, or can send only once, into a `File` with
 * `toFile`, so every attempt sends the same bytes (MB-3): a response-shaped body, a blob-shaped body
 * that is not a real `Blob` (one from node-fetch or another realm), or an async iterable such as a
 * Node read stream. A `ReadableStream` is left as it is. Any other body, and a body already read into
 * a `File` by an earlier attempt, is returned unchanged.
 */
const bufferBinaryBody = async (options: FinalRequestOptions): Promise<FinalRequestOptions> => {
  const { body } = options;
  const isForeignBlob = isBlobShaped(body) && !(body instanceof Blob);
  const isOneShotStream = isAsyncIterable(body) && !(body instanceof ReadableStream);
  const isBufferedBody = isResponseShaped(body) || isForeignBlob || isOneShotStream;
  return isBufferedBody ? { ...options, body: await toFile(body) } : options;
};
/** The environment variable the log level is read from when the `logLevel` option gives none. */
const logEnvName = /* @stainlex-slot logEnvName */ 'STAINLEX_LOG';

/** The log level when neither the `logLevel` option nor the log environment variable gives one. */
const defaultLogLevel: LogLevel = 'warn';

/** The longest server-directed delay before a retry (`retry-after-ms` / `retry-after`) that is honoured. */
const maxServerRetryDelayMs = 60 * 1000;

/**
 * The delay a failed response asks for before a retry, in milliseconds: `retry-after-ms`, else
 * `retry-after` as seconds or as an HTTP date. `undefined` when it asks for none that can be read.
 */
const readServerDelayMs = (responseHeaders: Headers | undefined): number | undefined => {
  const retryAfterMs = parseFloat(responseHeaders?.get('retry-after-ms') ?? '');
  if (!Number.isNaN(retryAfterMs)) {
    return retryAfterMs;
  }
  const retryAfter = responseHeaders?.get('retry-after') ?? null;
  if (retryAfter === null) {
    return undefined;
  }
  const retryAfterSeconds = parseFloat(retryAfter);
  if (!Number.isNaN(retryAfterSeconds)) {
    return retryAfterSeconds * 1000;
  }
  const retryAt = Date.parse(retryAfter);
  return Number.isNaN(retryAt) ? undefined : retryAt - Date.now();
};

// @stainlex-slot clientClassDoc
/**
 * The base class of the StainlexClient API client: its options, its credentials and the request loop.
 * The client class extends it with the API's resources.
 */
// @stainlex-slot-end
export class BaseStainlexClient {
  // @stainlex-slot statics
  static StainlexClient = this;

  static StainlexError = Errors.StainlexError;
  static APIError = Errors.APIError;
  // @stainlex-slot-end
  static DEFAULT_TIMEOUT = /* @stainlex-slot defaultTimeout */ 60000;

  /** Builds a `File` to upload from bytes, a `Blob`, a `Response` or a stream (see `toFile`). */
  static toFile: typeof toFile = toFile;

  // @stainlex-slot optionFields
  apiKey: string | null;
  bearerToken: string | null;
  clientId: string | null;
  clientSecret: string | null;
  // @stainlex-slot-end

  baseURL: string;
  maxRetries: number;
  timeout: number;
  logger: Logger;
  logLevel: LogLevel | undefined;
  fetchOptions: MergedRequestInit | undefined;

  private fetch: Fetch;
  protected _options: ClientOptions;
  // @stainlex-slot authFields
  /**
   * The header and query names whose values a log line writes as `***`, besides `authorization`,
   * `cookie` and `set-cookie`: each API-key security scheme's.
   */
  #redactedLogNames: RedactedLogNames = { headers: ['X-Api-Key'], queries: [] };
  /**
   * For each call that sent an OAuth2 token, how to discard the token its latest attempt sent, so a
   * 401 can stop it being reused. The calls are the keys, so a finished call holds nothing.
   */
  #tokenInvalidators = new WeakMap<FinalRequestOptions, () => void>();
  /** The calls already replayed after a 401, each of which is replayed at most once. */
  #replayedCalls = new WeakSet<FinalRequestOptions>();
  /**
   * The OAuth2 client-credentials tokens of the `OAuth` security scheme. Each client has its own, so a
   * `withOptions` copy fetches its own tokens.
   */
  #oAuthTokens = new ClientCredentialsTokenManager(this, () =>
    this.clientId === null || this.clientSecret === null ?
      null
    : {
        tokenURL: 'https://auth.example.invalid/oauth/token',
        clientID: this.clientId,
        clientSecret: this.clientSecret,
      },
  );
  // @stainlex-slot-end
  // @stainlex-slot idempotencyHeader
  protected idempotencyHeader?: string;
  // @stainlex-slot-end

  // @stainlex-slot constructorDoc
  /**
   * The StainlexClient API client. Each resource of the API is a property of the client.
   *
   * @param {string | null | undefined} [opts.apiKey=process.env['STAINLEX_API_KEY'] ?? null]
   * @param {string | null | undefined} [opts.bearerToken=process.env['STAINLEX_BEARER_TOKEN'] ?? null]
   * @param {string | null | undefined} [opts.clientId=process.env['STAINLEX_CLIENT_ID'] ?? null]
   * @param {string | null | undefined} [opts.clientSecret=process.env['STAINLEX_CLIENT_SECRET'] ?? null]
   * @param {Environment} [opts.environment=production] - The named environment to send requests to.
   * @param {string} [opts.baseURL=process.env['STAINLEX_BASE_URL'] ?? https://api.example.invalid] - A base URL to use instead of the environment's.
   * @param {number} [opts.timeout=60000] - The time limit on each attempt, in milliseconds.
   * @param {MergedRequestInit} [opts.fetchOptions] - Extra `RequestInit` options passed to every `fetch` call.
   * @param {Fetch} [opts.fetch] - The `fetch` function requests are sent with.
   * @param {number} [opts.maxRetries=2] - How many times a transient failure is retried.
   * @param {HeadersLike} opts.defaultHeaders - Headers sent with every request.
   * @param {Record<string, string | undefined>} opts.defaultQuery - Query parameters sent with every request.
   * @param {boolean} [opts.dangerouslyAllowBrowser=false] - Lets the client be constructed in a browser-like environment.
   */
  // @stainlex-slot-end
  constructor({
    // @stainlex-slot constructorOptions
    baseURL = readEnv('STAINLEX_BASE_URL'),
    apiKey = readEnv('STAINLEX_API_KEY') ?? null,
    bearerToken = readEnv('STAINLEX_BEARER_TOKEN') ?? null,
    clientId = readEnv('STAINLEX_CLIENT_ID') ?? null,
    clientSecret = readEnv('STAINLEX_CLIENT_SECRET') ?? null,
    // @stainlex-slot-end
    ...opts
  }: ClientOptions = {}) {
    // @stainlex-slot requiredChecks
    // Every credential is optional, so nothing is required here.
    this.#assertBrowserAllowed(opts.dangerouslyAllowBrowser);
    // @stainlex-slot-end
    // @stainlex-slot baseUrl
    if (baseURL !== undefined && baseURL !== null && opts.environment !== undefined) {
      throw new Errors.StainlexError('Ambiguous URL; give either `baseURL` or `environment`.');
    }
    this.baseURL = baseURL ?? environments[opts.environment ?? 'production'];
    // @stainlex-slot-end
    this._options = { ...opts, baseURL };
    this.timeout = opts.timeout ?? BaseStainlexClient.DEFAULT_TIMEOUT;
    this.logger = opts.logger ?? console;
    // The default is set first, so a bad value below is warned about at the default level.
    this.logLevel = defaultLogLevel;
    this.logLevel =
      readLogLevel(opts.logLevel, 'ClientOptions.logLevel', this) ??
      readLogLevel(readEnv(logEnvName), `process.env['${logEnvName}']`, this) ??
      defaultLogLevel;
    this.maxRetries = opts.maxRetries ?? /* @stainlex-slot defaultMaxRetries */ 2;
    this.fetchOptions = opts.fetchOptions;
    // A bare global `fetch` called as a method of this client would get the wrong `this`, which
    // browsers reject, so the default calls it as a plain function.
    this.fetch = opts.fetch ?? ((url, init): Promise<Response> => fetch(url, init));
    // @stainlex-slot optionAssignments
    this.apiKey = apiKey;
    this.bearerToken = bearerToken;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    // @stainlex-slot-end
  }

  // @stainlex-slot browserGuard
  /**
   * Refuses construction in a browser-like environment, where every user of the page could read the
   * client's credentials, unless the caller opted in with `dangerouslyAllowBrowser: true`.
   */
  #assertBrowserAllowed(dangerouslyAllowBrowser: boolean | undefined): void {
    if (dangerouslyAllowBrowser !== true && isRunningInBrowser()) {
      throw new Errors.StainlexError(
        'The StainlexClient client refuses to run in a browser-like environment, because every user of the page could read the credentials it sends. If you accept that risk, construct it with `dangerouslyAllowBrowser: true`.',
      );
    }
  }
  // @stainlex-slot-end

  /**
   * Builds a new client of the same class from this one's options, its resolved values and its
   * credentials, overridden by `options`. This client is not changed.
   */
  withOptions(options: Partial<ClientOptions>): this {
    const ClientClass = this.constructor as new (clientOptions: ClientOptions) => this;
    return new ClientClass({
      ...this._options,
      maxRetries: this.maxRetries,
      timeout: this.timeout,
      logger: this.logger,
      logLevel: this.logLevel,
      fetchOptions: this.fetchOptions,
      fetch: this.fetch,
      // @stainlex-slot withOptionsCarry
      // A base URL that came from an environment is not carried, so the copy resolves its own.
      baseURL:
        options.environment === undefined && (this._options.baseURL ?? '') !== '' ? this.baseURL : null,
      // A base URL the override gives clears the environment the copy would otherwise inherit.
      environment: (options.baseURL ?? '') === '' ? this._options.environment : undefined,
      apiKey: this.apiKey,
      bearerToken: this.bearerToken,
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      // @stainlex-slot-end
      ...options,
    });
  }

  // @stainlex-slot authMembers
  /**
   * Checks the merged headers of a request before it is sent. No credential is required yet.
   */
  protected validateHeaders({ values, nulls }: NullableHeaders): void {
    // Every credential is optional at send time until authentication is checked here (F11).
  }

  /**
   * The credentials a request carries: the headers of each security scheme `#selectHelpers` picks
   * for it, merged in scheme order.
   */
  protected async authHeaders(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {
    const helpers = this.#selectHelpers(opts);
    return buildHeaders([
      helpers.has('apiKeyAuth') ? await this.apiKeyAuth(opts) : undefined,
      helpers.has('bearerAuth') ? await this.bearerAuth(opts) : undefined,
      helpers.has('oAuth') ? await this.oAuth(opts) : undefined,
    ]);
  }

  /**
   * The credentials a request carries in its query. Every one of the stand-in's schemes sends
   * headers, so it sends none.
   */
  protected authQuery(_opts: FinalRequestOptions): Promise<Record<string, string> | undefined> {
    return Promise.resolve(undefined);
  }

  /**
   * The headers the `ApiKeyAuth` security scheme sends.
   */
  protected apiKeyAuth(_opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {
    return Promise.resolve(buildHeaders([{ 'X-Api-Key': this.apiKey }]));
  }

  /**
   * The headers the `BearerAuth` security scheme sends.
   */
  protected bearerAuth(_opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {
    return Promise.resolve(
      buildHeaders([{ Authorization: this.bearerToken === null ? undefined : `Bearer ${this.bearerToken}` }]),
    );
  }

  /**
   * The headers the `OAuth` security scheme sends: `Authorization: Bearer <token>`, with a token for the
   * scopes the alternative `#selectHelpers` picks asks of the scheme. The stand-in has no root
   * security list, so a request without `__security` asks for no scopes here; the generated helper
   * asks for the scheme's root scopes. Nothing when the client id or secret is unset.
   * The token sent is recorded, so a 401 can discard it before the request is replayed.
   */
  protected async oAuth(opts: FinalRequestOptions): Promise<NullableHeaders | undefined> {
    if (this.clientId === null || this.clientSecret === null) {
      return undefined;
    }
    const requirement = opts.__security === undefined ? [] : this.#selectHelpers(opts).get('oAuth');
    const token = await this.#oAuthTokens.getToken(typeof requirement === 'object' ? requirement : []);
    this.#tokenInvalidators.set(opts, () => {
      this.#oAuthTokens.invalidate(token);
    });
    return buildHeaders([{ Authorization: `Bearer ${token}` }]);
  }

  /**
   * Sends a call again at once after a 401 rejected the OAuth2 token it sent: the token is discarded,
   * if it is still the cached one, so the replay is sent with a fresh one.
   *
   * The replay is not a retry: it waits for nothing and leaves the retries remaining as they were, so
   * it sends the same idempotency key and `X-Stainless-Retry-Count` as the rejected attempt. A call is
   * replayed once, so a second 401 is thrown as `AuthenticationError`. Whether a failure of the replay
   * is then retried under the remaining retries, as here, is UNCONFIRMED.
   *
   * @returns the replay's outcome, or `undefined` when the call sent no OAuth2 token or was replayed
   *   already.
   */
  private async replayWithFreshToken(
    options: FinalRequestOptions,
    retriesRemaining: number,
    response: Response,
  ): Promise<APIResponseProps | undefined> {
    const invalidateToken = this.#tokenInvalidators.get(options);
    if (invalidateToken === undefined || this.#replayedCalls.has(options)) {
      return undefined;
    }
    this.#replayedCalls.add(options);
    invalidateToken();
    // Nothing is read from a response that is replayed.
    await response.body?.cancel().catch(() => undefined);
    return this.makeRequest(options, retriesRemaining);
  }

  /**
   * The helpers of the security schemes whose credentials a request carries, each with what the
   * request asks of its scheme (`true`, or the scopes). Without `__security`, every scheme's, each
   * `true`. With it, the first alternative, in listed order, whose client options are all set; `{}`
   * picks none. A scheme the client does not have is never set.
   *
   * @throws {StainlexError} when no alternative's options are all set, naming the options that
   * would satisfy each, before anything is sent.
   */
  #selectHelpers(opts: FinalRequestOptions): ReadonlyMap<string, true | readonly string[]> {
    const schemes: Record<string, { helper: string; options: Record<string, boolean> } | undefined> = {
      apiKeyAuth: { helper: 'apiKeyAuth', options: { apiKey: this.apiKey !== null } },
      bearerAuth: { helper: 'bearerAuth', options: { bearerToken: this.bearerToken !== null } },
      oAuth: {
        helper: 'oAuth',
        options: { clientId: this.clientId !== null, clientSecret: this.clientSecret !== null },
      },
    };
    const security = opts.__security;
    if (security === undefined) {
      return new Map(
        Object.values(schemes).flatMap((scheme) =>
          scheme === undefined ? [] : [[scheme.helper, true] as const],
        ),
      );
    }
    const choices: string[] = [];
    for (const alternative of [security].flat()) {
      const entries = Object.entries(alternative);
      const picked = entries.flatMap(([key, requirement]) => {
        const scheme = Object.prototype.hasOwnProperty.call(schemes, key) ? schemes[key] : undefined;
        return scheme === undefined ? [] : [{ ...scheme, requirement }];
      });
      if (picked.length < entries.length) {
        continue;
      }
      if (picked.every(({ options }) => Object.values(options).every(Boolean))) {
        return new Map(picked.map(({ helper, requirement }) => [helper, requirement] as const));
      }
      choices.push(picked.flatMap(({ options }) => Object.keys(options)).join(' and '));
    }
    throw new Errors.StainlexError(`No credentials for this request: set ${choices.join(', or ')}.`);
  }
  // @stainlex-slot-end

  /**
   * Whether the base URL is not the selected environment's, in which case a call's `defaultBaseURL`
   * does not replace it.
   */
  #baseURLOverridden(): boolean {
    // @stainlex-slot baseUrlOverridden
    return this.baseURL !== environments[this._options.environment ?? 'production'];
    // @stainlex-slot-end
  }

  /**
   * The query parameters sent with every request: the options the client sends as query parameters,
   * then the `defaultQuery` option.
   */
  protected defaultQuery(): Record<string, string | undefined> | undefined {
    // @stainlex-slot defaultQuery
    return this._options.defaultQuery;
    // @stainlex-slot-end
  }

  /**
   * The idempotency key of a call that gives none: `stainless-node-retry-` and a random UUID. It is
   * made once per call, before its first attempt, and sent on every attempt.
   */
  protected defaultIdempotencyKey(): string {
    return `stainless-node-retry-${uuid4()}`;
  }

  /**
   * The `User-Agent` every request sends: the client class's name, `/JS ` and the SDK's version, such
   * as `Acme/JS 0.1.0-alpha.1`.
   */
  private getUserAgent(): string {
    return `${this.constructor.name}/JS ${VERSION}`;
  }

  /**
   * Encodes a request's query string. Override it to encode a query another way.
   */
  protected stringifyQuery(query: object | Record<string, unknown>): string {
    return stringifyQuery(query, queryFormat);
  }

  /**
   * Builds the error a failed response is thrown as: the status class for its status, or `APIError`.
   */
  protected makeStatusError(
    status: number,
    error: Object,
    message: string | undefined,
    headers: Headers,
  ): Errors.APIError {
    return Errors.APIError.generate(status, error, message, headers);
  }

  /**
   * The URL a request is sent to: the path on the base URL, unless it is absolute, with its query
   * built from the query the path already carries, then `defaultQuery()`, then the call's own, later
   * winning. A call's `undefined` removes a parameter.
   *
   * A call's `defaultBaseURL`, the server of its own endpoint, replaces the client's base URL unless that
   * is not its environment's (LI `a443d3c3` `client.ts:607-609`).
   */
  buildURL(path: string, query: Record<string, unknown> | null | undefined, defaultBaseURL?: string): string {
    const useDefaultBaseURL =
      !this.#baseURLOverridden() && defaultBaseURL !== undefined && defaultBaseURL !== '';
    const baseURL = useDefaultBaseURL ? defaultBaseURL : this.baseURL;
    const url =
      isAbsoluteURL(path) ?
        new URL(path)
      : new URL(baseURL + (baseURL.endsWith('/') && path.startsWith('/') ? path.slice(1) : path));
    const defaultQuery = this.defaultQuery();
    if (!isEmptyObj(defaultQuery) || !isEmptyObj(query)) {
      const pathQuery = Object.fromEntries(url.searchParams);
      url.search = this.stringifyQuery({ ...pathQuery, ...defaultQuery, ...query });
    }
    return url.toString();
  }

  /**
   * Runs before each attempt is built, and may change its options. It does nothing unless overridden.
   */
  protected prepareOptions(options: FinalRequestOptions): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Runs on each built attempt before it is sent, and may change it, for example to add a header that
   * depends on the method or URL. It does nothing unless overridden.
   */
  protected prepareRequest(
    request: RequestInit,
    { url, options }: { url: string; options: FinalRequestOptions },
  ): Promise<void> {
    return Promise.resolve();
  }

  get<Rsp>(path: string, opts?: PromiseOrValue<RequestOptions>): APIPromise<Rsp> {
    return this.methodRequest('get', path, opts);
  }

  post<Rsp>(path: string, opts?: PromiseOrValue<RequestOptions>): APIPromise<Rsp> {
    return this.methodRequest('post', path, opts);
  }

  patch<Rsp>(path: string, opts?: PromiseOrValue<RequestOptions>): APIPromise<Rsp> {
    return this.methodRequest('patch', path, opts);
  }

  put<Rsp>(path: string, opts?: PromiseOrValue<RequestOptions>): APIPromise<Rsp> {
    return this.methodRequest('put', path, opts);
  }

  delete<Rsp>(path: string, opts?: PromiseOrValue<RequestOptions>): APIPromise<Rsp> {
    return this.methodRequest('delete', path, opts);
  }

  private methodRequest<Rsp>(
    method: HTTPMethod,
    path: string,
    opts?: PromiseOrValue<RequestOptions>,
  ): APIPromise<Rsp> {
    const toFinalOptions = (callOptions: RequestOptions | undefined): FinalRequestOptions => ({
      method,
      path,
      ...callOptions,
    });
    return this.request(Promise.resolve(opts).then(toFinalOptions));
  }

  /**
   * Sends a request, retrying transient failures, and returns a promise of its parsed body.
   */
  request<Rsp>(
    options: PromiseOrValue<FinalRequestOptions>,
    remainingRetries: number | null = null,
  ): APIPromise<Rsp> {
    return new APIPromise<Rsp>(this, this.makeRequest(options, remainingRetries));
  }

  /**
   * Sends one attempt and decides what follows: its response, a retry, or the error it is thrown as.
   *
   * A failure to get any response is retried while retries remain; after the last it is a timeout
   * when the attempt was cut short, else a connection error. A failed response is retried when
   * `shouldRetry` says so, else read into its status error. The caller's abort wins over everything.
   *
   * Each attempt is logged (F18 contract 8): `sending request` at debug, then its response or failure
   * at info and debug, with the credentials redacted. A retry is logged with the ID of the call's
   * first attempt, `retryOfRequestLogID`. The lines are written by the `internal/utils/log` helpers.
   */
  private async makeRequest(
    optionsInput: PromiseOrValue<FinalRequestOptions>,
    retriesRemaining: number | null,
    retryOfRequestLogID?: string,
  ): Promise<APIResponseProps> {
    const options = await bufferBinaryBody(await optionsInput);
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const retriesLeft = retriesRemaining ?? maxRetries;
    // A function, not a stored flag: the caller can abort while any of the awaits below is pending.
    const isAbortedByCaller = (): boolean => options.signal?.aborted === true;

    await this.prepareOptions(options);
    const attempt = await this.buildRequest(options, { retryCount: maxRetries - retriesLeft });
    await this.prepareRequest(attempt.req, { url: attempt.url, options });
    const attemptLog = logAttemptStart(this, this.#redactedLogNames, {
      options,
      url: attempt.url,
      headers: attempt.req.headers,
      retryOfRequestLogID,
    });
    if (isAbortedByCaller()) {
      throw new Errors.APIUserAbortError();
    }

    const attemptController = new AbortController();
    let response: Response;
    try {
      response = await this.fetchWithTimeout(attempt.url, attempt.req, attempt.timeout, attemptController);
    } catch (thrown) {
      if (isAbortedByCaller()) {
        throw new Errors.APIUserAbortError();
      }
      const failure = castToError(thrown);
      const isTimeout = attemptController.signal.aborted || isAbortError(failure);
      logConnectionFailure(attemptLog, failure, isTimeout, retriesLeft);
      if (retriesLeft > 0) {
        return this.retryRequest(options, retriesLeft, attemptLog.retryLogID);
      }
      throw isTimeout ?
          new Errors.APIConnectionTimeoutError()
        : new Errors.APIConnectionError({ cause: failure });
    }

    if (response.ok) {
      logResponse(attemptLog, response);
      const { requestLogID, startTime } = attemptLog;
      return {
        response,
        options,
        controller: attemptController,
        requestLogID,
        retryOfRequestLogID,
        startTime,
      };
    }
    // @stainlex-slot authReplay
    if (response.status === 401) {
      const replayed = await this.replayWithFreshToken(options, retriesLeft, response);
      if (replayed !== undefined) {
        return replayed;
      }
    }
    // @stainlex-slot-end
    const isRetryable = await this.shouldRetry(response);
    if (retriesLeft > 0 && isRetryable) {
      // Nothing is read from a response that is retried.
      await response.body?.cancel().catch(() => undefined);
      logRetriedResponse(attemptLog, response, retriesLeft);
      return this.retryRequest(options, retriesLeft, attemptLog.retryLogID, response.headers);
    }
    let failedBodyText = '';
    try {
      failedBodyText = await response.text();
    } catch {
      if (isAbortedByCaller()) {
        throw new Errors.APIUserAbortError();
      }
    }
    // A JSON object body becomes the error's `error`; any other text becomes its message.
    const parsedBody = safeJSON(failedBodyText);
    const errorObject = typeof parsedBody === 'object' && parsedBody !== null ? parsedBody : undefined;
    const message = errorObject === undefined && failedBodyText !== '' ? failedBodyText : undefined;
    logFailedResponse(attemptLog, response, isRetryable, message);
    // A body that is not JSON gives `undefined`, which the reference's `Object` parameter does not say.
    throw this.makeStatusError(response.status, errorObject as Object, message, response.headers);
  }

  // @stainlex-slot listMethods
  getAPIList<Item, PageClass extends AbstractPage<Item> = AbstractPage<Item>>(
    path: string,
    Page: new (...args: any[]) => PageClass,
    opts?: PromiseOrValue<RequestOptions>,
  ): PagePromise<PageClass, Item> {
    const toListOptions = (callOptions: RequestOptions | undefined): FinalRequestOptions => ({
      method: 'get',
      path,
      ...callOptions,
    });
    return this.requestAPIList(Page, Promise.resolve(opts).then(toListOptions));
  }

  requestAPIList<Item = unknown, PageClass extends AbstractPage<Item> = AbstractPage<Item>>(
    Page: new (...args: ConstructorParameters<typeof Pagination.AbstractPage>) => PageClass,
    options: PromiseOrValue<FinalRequestOptions>,
  ): PagePromise<PageClass, Item> {
    return new PagePromise<PageClass, Item>(this, this.makeRequest(options, null), Page);
  }
  // @stainlex-slot-end

  /**
   * Sends one attempt with `fetch`, bounded by a timer of `ms` milliseconds and by the caller's
   * signal, either of which aborts `controller`.
   *
   * The timer covers the wait for the response headers. The caller's signal stays linked once a
   * response arrives, so an abort while the body is read cancels the read; after a failed attempt
   * it is unlinked, since nothing more will be read.
   */
  async fetchWithTimeout(
    url: RequestInfo,
    init: RequestInit | undefined,
    ms: number,
    controller: AbortController,
  ): Promise<Response> {
    const callerSignal = init?.signal ?? null;
    const abortAttempt = this._makeAbort(controller);
    const timer = setTimeout(abortAttempt, ms);
    callerSignal?.addEventListener('abort', abortAttempt, { once: true });
    // Methods are sent upper-case: some runtimes reject a lower-case `patch`.
    const attemptInit: RequestInit = {
      ...init,
      method: (init?.method ?? 'get').toUpperCase(),
      signal: controller.signal,
    };
    try {
      // Called with no `this`: some runtimes reject a `fetch` bound to another object.
      return await this.fetch.call(undefined, url, attemptInit);
    } catch (error) {
      callerSignal?.removeEventListener('abort', abortAttempt);
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Whether a failed response is worth retrying: 408, 409, 429 and every 5xx are, unless the server
   * says otherwise with `x-should-retry`.
   */
  private shouldRetry(response: Response): Promise<boolean> {
    const shouldRetryHeader = response.headers.get('x-should-retry');
    if (shouldRetryHeader === 'true' || shouldRetryHeader === 'false') {
      return Promise.resolve(shouldRetryHeader === 'true');
    }
    const { status } = response;
    return Promise.resolve(status === 408 || status === 409 || status === 429 || status >= 500);
  }

  /**
   * Waits, then sends the request again with one retry fewer.
   *
   * A delay the server asks for (`retry-after-ms`, else `retry-after` in seconds or as an HTTP date)
   * is honoured when it is between 0 and 60 seconds, `0` included (F12 contract 4); otherwise the
   * backoff is used. The next attempt is logged as a retry of `retryOfRequestLogID`, the call's first
   * attempt.
   */
  private async retryRequest(
    options: FinalRequestOptions,
    retriesRemaining: number,
    retryOfRequestLogID: string,
    responseHeaders?: Headers,
  ): Promise<APIResponseProps> {
    const serverDelayMs = readServerDelayMs(responseHeaders);
    const isServerDelayHonoured =
      serverDelayMs !== undefined && serverDelayMs >= 0 && serverDelayMs <= maxServerRetryDelayMs;
    await sleep(
      isServerDelayHonoured ? serverDelayMs : (
        this.calculateDefaultRetryTimeoutMillis(retriesRemaining, options.maxRetries ?? this.maxRetries)
      ),
    );
    return this.makeRequest(options, retriesRemaining - 1, retryOfRequestLogID);
  }

  /**
   * The backoff before a retry: `min(first × 2^n, ceiling)` for the n-th retry (from 0), less a
   * random jitter of up to a quarter. The first delay and the ceiling are written in seconds.
   */
  private calculateDefaultRetryTimeoutMillis(retriesRemaining: number, maxRetries: number): number {
    const firstDelayMs = /* @stainlex-slot initialRetryDelay */ 0.5 * 1000;
    const ceilingMs = /* @stainlex-slot maxRetryDelay */ 8 * 1000;
    const retryIndex = maxRetries - retriesRemaining;
    const backoffMs = Math.min(firstDelayMs * 2 ** retryIndex, ceilingMs);
    return backoffMs * (1 - 0.25 * Math.random());
  }

  /**
   * Builds one attempt of a request: its URL, its `fetch` arguments and its time limit. `retryCount`
   * is how many attempts of the call came before this one, `0` on the first.
   *
   * The `fetch` arguments end with the client's `fetchOptions`, then the call's, the later winning.
   * They are merged here, not in `fetchWithTimeout`, so `prepareRequest` sees them.
   */
  async buildRequest(
    inputOptions: FinalRequestOptions,
    { retryCount = 0 }: { retryCount?: number } = {},
  ): Promise<{ req: FinalizedRequestInit; url: string; timeout: number }> {
    const options = { ...inputOptions };
    const url = this.buildURL(
      options.path,
      // @stainlex-slot authQuery
      // A credential sent in the query goes over the path's own query and under the default query
      // and the call's own: `buildURL` lays both over it again.
      (await this.authQuery(options).then(
        (authQuery) => authQuery && { ...authQuery, ...this.defaultQuery(), ...options.query },
      )) ??
        // @stainlex-slot-end
        // As the reference SDK does: a call's query is an object of named values.
        (options.query as Record<string, unknown> | null | undefined),
      options.defaultBaseURL,
    );
    const { bodyHeaders, body } = this.buildBody(options);
    const req: FinalizedRequestInit = {
      method: options.method,
      // The caller's own options, as the reference SDK passes them, so the idempotency key written
      // back on the first attempt is the one every retry sends.
      headers: await this.buildHeaders(inputOptions, bodyHeaders, retryCount),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(body === undefined ? {} : { body }),
      // A stream body is sent while the response may already be arriving, which fetch must be told.
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
      ...this.fetchOptions,
      ...options.fetchOptions,
    };
    return { req, url, timeout: options.timeout ?? this.timeout };
  }

  /**
   * Merges a request's headers, later winning: the idempotency key, the client's own, the
   * credentials, the `defaultHeaders` option, the body's headers, then the call's own. A `null`
   * removes a header an earlier group set.
   *
   * The client's own are `Accept`, `User-Agent`, the retry visibility headers, the platform headers,
   * the configured default headers and the options sent as headers. Every attempt sends
   * `X-Stainless-Retry-Count`, and `X-Stainless-Timeout`, in whole seconds, when the call or its
   * method sets a timeout above 0. The client's own timeout is never sent (ruling OD-42).
   *
   * A non-GET request of a client with an idempotency header sends the call's `idempotencyKey`. A
   * call that gives none gets `defaultIdempotencyKey()` written back to its options on its first
   * attempt, so every retry sends the same key.
   */
  private async buildHeaders(
    options: FinalRequestOptions,
    bodyHeaders: HeadersLike,
    retryCount: number,
  ): Promise<Headers> {
    const idempotencyHeaders: Record<string, string> = {};
    if (this.idempotencyHeader !== undefined && options.method !== 'get') {
      options.idempotencyKey ??= this.defaultIdempotencyKey();
      idempotencyHeaders[this.idempotencyHeader] = options.idempotencyKey;
    }
    const headers = buildHeaders([
      idempotencyHeaders,
      {
        // @stainlex-slot defaultHeaders
        Accept: 'application/json',
        'User-Agent': this.getUserAgent(),
        'X-Stainless-Retry-Count': String(retryCount),
        ...((options.timeout ?? 0) > 0 ?
          { 'X-Stainless-Timeout': String(Math.trunc((options.timeout ?? 0) / 1000)) }
        : {}),
        ...getPlatformHeaders(),
        ...(isRunningInBrowser() ? { 'X-Stainlex-Browser': '1' } : {}),
        // @stainlex-slot-end
      },
      await this.authHeaders(options),
      this._options.defaultHeaders,
      bodyHeaders,
      options.headers,
    ]);
    this.validateHeaders(headers);
    return headers.values;
  }

  /**
   * Builds the abort callback of one attempt. It is a method of its own so the callback holds only the
   * controller, not the request, while it stays registered on a long-lived caller signal.
   */
  private _makeAbort(controller: AbortController): () => void {
    return () => {
      controller.abort();
    };
  }

  /**
   * Encodes a request's body. A form, a `Blob`, raw bytes or a stream is sent as it is, and `fetch`
   * sets its `Content-Type` unless the call does; so is a string when the call sets a `Content-Type`.
   * An iterator or async iterable is streamed with `ReadableStreamFrom`, with no `Content-Type` of its
   * own. Anything else is sent as JSON.
   */
  private buildBody(options: FinalRequestOptions): EncodedBody {
    const { body } = options;
    if (body === undefined) {
      return { bodyHeaders: undefined, body: undefined };
    }
    const isTypedText =
      typeof body === 'string' && buildHeaders([options.headers]).values.has('content-type');
    if (isRawBody(body) || isTypedText) {
      return { bodyHeaders: undefined, body };
    }
    if (isIteratedBody(body)) {
      return { bodyHeaders: undefined, body: ReadableStreamFrom(body) };
    }
    return { bodyHeaders: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  }
  // @stainlex-slot clientMembers
  // @stainlex-slot-end
}
