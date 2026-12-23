import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';

import type { IHttpRequester, IMonitorHttpExchange, ITimer } from '@stainlex/monitor';

import {
  postmanApiDefaultRetryWaitSeconds,
  postmanApiMaxCollectionBytes,
  postmanApiMaxErrorNameLength,
  postmanApiMaxRetries,
  postmanApiMaxRetryWaitSeconds,
  postmanApiTimeoutMs,
  postmanApiUserAgent,
  postmanApiWriteTimeoutMs,
  postmanServiceLimitExhaustedName,
} from '../constants/postman-api.constant.js';
import { PostmanAccessDeniedException } from '../exceptions/postman-access-denied.exception.js';
import { PostmanCollectionNotFoundException } from '../exceptions/postman-collection-not-found.exception.js';
import { PostmanRateLimitedException } from '../exceptions/postman-rate-limited.exception.js';
import { PostmanRequestFailedException } from '../exceptions/postman-request-failed.exception.js';
import type { IPostmanApiErrorBody } from '../interfaces/i-postman-api-error-body.js';
import type { IPostmanApiRequest } from '../interfaces/i-postman-api-request.js';
import type { IPostmanApiSettings } from '../interfaces/i-postman-api-settings.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanCreateAnswerCollection } from '../interfaces/i-postman-create-answer.js';
import type { IPostmanCreatedCollection } from '../interfaces/i-postman-created-collection.js';
import type { IPostmanRemoteCollection } from '../interfaces/i-postman-remote-collection.js';
import { postmanApiErrorBodySchema } from '../schemas/postman-api-error-body.schema.js';
import { postmanCreateAnswerSchema } from '../schemas/postman-create-answer.schema.js';
import { postmanRemoteCollectionSchema } from '../schemas/postman-remote-collection.schema.js';
import { removeTrailingSeparators } from './trailing-separators.function.js';

/** The lowest status code that is not a success. */
const firstNonSuccessStatus = 300;

/** The keys a create removes everywhere, so Postman assigns its own identifiers (design 2 section 5.1, R-8). */
const identifierKeys: ReadonlySet<string> = new Set(['id', '_postman_id']);

/**
 * Drops every identifier key while a collection is serialised.
 *
 * @param key - the property being serialised.
 * @param value - its value.
 * @returns `undefined` for an identifier key, which `JSON.stringify` leaves out, else the value.
 */
function dropIdentifiers(key: string, value: unknown): unknown {
  return identifierKeys.has(key) ? undefined : value;
}

/**
 * The only door to the Postman API: reads, replaces and creates collections over JSON, through the HTTP requester
 * port (F49 design 2 sections 5.2 to 5.4).
 *
 * @remarks
 * The key goes in the `x-api-key` header and nowhere else: not in a URL, a body, an exception message or a log. The
 * requester keeps a redirect on the request's own host, so the key never reaches another one. A response body is never
 * echoed; a failure names the route, the status and Postman's error `name`. A 429 is retried after its wait, at most
 * twice, through the timer.
 */
export class PostmanApiClient {
  private readonly validateRemoteCollection: ValidateFunction<IPostmanRemoteCollection>;

  private readonly validateCreateAnswer: ValidateFunction<IPostmanCreateAnswerCollection>;

  private readonly validateErrorBody: ValidateFunction<IPostmanApiErrorBody>;

  /**
   * @param requester - sends the request; specs pass an in-memory fake.
   * @param timer - waits out a `Retry-After`; specs pass one that never sleeps.
   * @param settings - the base URL and the key.
   */
  constructor(
    private readonly requester: IHttpRequester,
    private readonly timer: ITimer,
    private readonly settings: IPostmanApiSettings,
  ) {
    const ajv = new Ajv();
    this.validateRemoteCollection = ajv.compile<IPostmanRemoteCollection>(
      postmanRemoteCollectionSchema,
    );
    this.validateCreateAnswer =
      ajv.compile<IPostmanCreateAnswerCollection>(postmanCreateAnswerSchema);
    this.validateErrorBody = ajv.compile<IPostmanApiErrorBody>(postmanApiErrorBodySchema);
  }

  /**
   * Reads one collection.
   *
   * @param collectionUid - the collection's UID.
   * @returns the collection, narrowed to the fields the merge reads; every other field stays on it.
   * @throws PostmanCollectionNotFoundException - when Postman has no such collection.
   * @throws PostmanAccessDeniedException - on a 401 or 403.
   * @throws PostmanRateLimitedException - when the retries or the quota run out.
   * @throws PostmanRequestFailedException - for any other failure, or a body that is not the expected shape.
   */
  async readCollection(collectionUid: string): Promise<IPostmanRemoteCollection> {
    const route = this.collectionRoute(collectionUid);
    const body = await this.exchange({
      method: 'GET',
      route,
      collectionUid,
      payload: null,
      timeoutMs: postmanApiTimeoutMs,
    });
    const collection = this.unwrapCollection(`GET ${route}`, body);
    if (!this.validateRemoteCollection(collection)) {
      throw this.shapeFailure(`GET ${route}`, this.validateRemoteCollection.errors?.[0]);
    }
    return collection;
  }

  /**
   * Replaces one collection with `collection` (Postman's `PUT` replaces, it does not merge).
   *
   * @param collectionUid - the collection's UID.
   * @param collection - the whole new collection.
   * @throws PostmanRequestFailedException - when the collection is over Postman's 100 MB, or for any failure `readCollection` names.
   */
  async replaceCollection(collectionUid: string, collection: IPostmanCollection): Promise<void> {
    const route = this.collectionRoute(collectionUid);
    const payload = this.encodePayload(`PUT ${route}`, JSON.stringify({ collection }));
    await this.exchange({
      method: 'PUT',
      route,
      collectionUid,
      payload,
      timeoutMs: postmanApiWriteTimeoutMs,
    });
  }

  /**
   * Creates a collection in a workspace, with every `id` and `_postman_id` removed so Postman assigns its own.
   *
   * @param workspaceId - the workspace to create it in; Postman otherwise picks the oldest personal one.
   * @param collection - the collection to create.
   * @returns the new collection's ID and UID.
   * @throws PostmanRequestFailedException - when the collection is over 100 MB, the answer carries no ID, or for any
   * failure `readCollection` names (but not-found).
   */
  async createCollection(
    workspaceId: string,
    collection: IPostmanCollection,
  ): Promise<IPostmanCreatedCollection> {
    const route = `/collections?workspace=${encodeURIComponent(workspaceId)}`;
    const payload = this.encodePayload(
      `POST ${route}`,
      JSON.stringify({ collection }, dropIdentifiers),
    );
    const body = await this.exchange({
      method: 'POST',
      route,
      collectionUid: null,
      payload,
      timeoutMs: postmanApiWriteTimeoutMs,
    });
    const created = this.unwrapCollection(`POST ${route}`, body);
    if (!this.validateCreateAnswer(created)) {
      throw this.shapeFailure(`POST ${route}`, this.validateCreateAnswer.errors?.[0]);
    }
    return { id: created.id, uid: created.uid ?? created.id };
  }

  /**
   * @param collectionUid - the collection's UID.
   * @returns the route of the collection, the UID escaped as a path segment.
   */
  private collectionRoute(collectionUid: string): string {
    return `/collections/${encodeURIComponent(collectionUid)}`;
  }

  /**
   * @param label - the request, for the refusal.
   * @param json - the serialised body.
   * @returns the body encoded as UTF-8.
   * @throws PostmanRequestFailedException - when it is over Postman's 100 MB, before anything is sent.
   */
  private encodePayload(label: string, json: string): Uint8Array {
    const payload = new TextEncoder().encode(json);
    if (payload.byteLength > postmanApiMaxCollectionBytes) {
      throw new PostmanRequestFailedException(
        label,
        `the collection is ${String(payload.byteLength)} bytes, over Postman's limit of ${String(postmanApiMaxCollectionBytes)} bytes`,
      );
    }
    return payload;
  }

  /**
   * Sends a request, retrying a 429 after its wait, and returns the body of a success.
   *
   * @param request - the request.
   * @returns the response body of a 2xx answer.
   * @throws PostmanAccessDeniedException - on a 401 or 403.
   * @throws PostmanCollectionNotFoundException - on a not-found answer for a named collection.
   * @throws PostmanRateLimitedException - when the retries or the quota run out.
   * @throws PostmanRequestFailedException - for anything else.
   */
  private async exchange(request: IPostmanApiRequest): Promise<Uint8Array> {
    const label = `${request.method} ${request.route}`;
    const signal = new AbortController().signal;
    for (let retries = 0; ; retries += 1) {
      const exchange = await this.requester.send(
        {
          method: request.method,
          url: `${removeTrailingSeparators(this.settings.baseUrl, '/')}${request.route}`,
          headers: {
            'x-api-key': this.settings.apiKey,
            accept: 'application/json',
            'content-type': 'application/json',
            'user-agent': postmanApiUserAgent,
          },
          body: request.payload,
          timeoutMs: request.timeoutMs,
          allowedHosts: [],
        },
        signal,
      );
      if (exchange.failure !== null) {
        throw new PostmanRequestFailedException(label, exchange.failure.reason);
      }
      if (exchange.status < firstNonSuccessStatus) {
        return exchange.body;
      }
      const errorName = this.readErrorName(exchange.body);
      if (exchange.status !== 429) {
        throw this.refuse(request, label, exchange.status, errorName);
      }
      const waitMs = this.resolveRetryWaitMs(label, exchange, errorName, retries);
      await this.timer.wait(waitMs, signal);
    }
  }

  /**
   * @param request - the request that failed.
   * @param label - the request, for the refusal.
   * @param status - the HTTP status, not a success and not 429.
   * @param errorName - Postman's error name or title, or `null`.
   * @returns the typed refusal for the status.
   */
  private refuse(
    request: IPostmanApiRequest,
    label: string,
    status: number,
    errorName: string | null,
  ):
    | PostmanAccessDeniedException
    | PostmanCollectionNotFoundException
    | PostmanRequestFailedException {
    if (status === 401 || status === 403) {
      return new PostmanAccessDeniedException(label, status);
    }
    if (this.isNotFound(status, errorName) && request.collectionUid !== null) {
      return new PostmanCollectionNotFoundException(request.collectionUid);
    }
    const named = errorName === null ? '' : `, ${errorName}`;
    return new PostmanRequestFailedException(label, `status ${String(status)}${named}`);
  }

  /**
   * @param status - the HTTP status.
   * @param errorName - Postman's error name or title, or `null`.
   * @returns whether the answer says the collection does not exist: a 404, or a 400 whose error says not found.
   */
  private isNotFound(status: number, errorName: string | null): boolean {
    return status === 404 || (status === 400 && /not.?found/i.test(errorName ?? ''));
  }

  /**
   * @param exchange - a 429 answer.
   * @returns the seconds its `Retry-After` (else `X-RateLimit-RetryAfter`) names, else the default wait. A blank
   *   header counts as absent, not as `0` (which `Number('')` reads it as); an HTTP date is not parsed (ruling R17:
   *   Postman sends seconds).
   */
  private readRetryAfterSeconds(exchange: IMonitorHttpExchange): number {
    const header = (
      exchange.headers['retry-after'] ?? exchange.headers['x-ratelimit-retryafter']
    )?.trim();
    const parsed = Number(header);
    return header !== undefined && header !== '' && Number.isFinite(parsed) && parsed >= 0
      ? parsed
      : postmanApiDefaultRetryWaitSeconds;
  }

  /**
   * Decides how long to wait before retrying a 429.
   *
   * @param label - the request, for the refusal.
   * @param exchange - the 429 answer.
   * @param errorName - Postman's error name or title, or `null`.
   * @param retries - how many retries this request has had.
   * @returns the wait in milliseconds.
   * @throws PostmanRateLimitedException - on an exhausted quota, a wait over 60 s or a third 429.
   */
  private resolveRetryWaitMs(
    label: string,
    exchange: IMonitorHttpExchange,
    errorName: string | null,
    retries: number,
  ): number {
    if (
      errorName === postmanServiceLimitExhaustedName ||
      exchange.headers['ratelimit-remaining-month'] === '0'
    ) {
      throw new PostmanRateLimitedException(label, 'the monthly API quota is spent');
    }
    const seconds = this.readRetryAfterSeconds(exchange);
    if (seconds > postmanApiMaxRetryWaitSeconds) {
      throw new PostmanRateLimitedException(label, `retry after ${String(seconds)} s`);
    }
    if (retries >= postmanApiMaxRetries) {
      throw new PostmanRateLimitedException(
        label,
        `still limited after ${String(postmanApiMaxRetries)} retries`,
      );
    }
    return seconds * 1000;
  }

  /**
   * @param body - an error answer's body, any bytes.
   * @returns the error's `name`, else its `title`, cut to {@link postmanApiMaxErrorNameLength} characters so a long
   *   one cannot flood a message; `null` when the body has neither.
   */
  private readErrorName(body: Uint8Array): string | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return null;
    }
    if (!this.validateErrorBody(parsed)) {
      return null;
    }
    const errorName = parsed.error?.name ?? parsed.error?.title ?? null;
    return errorName === null ? null : errorName.slice(0, postmanApiMaxErrorNameLength);
  }

  /**
   * @param label - the request, for the refusal.
   * @param body - the response body: `{ collection }`.
   * @returns the envelope's `collection`, parsed JSON that the caller narrows at once.
   * @throws PostmanRequestFailedException - when the body is not JSON or has no `collection`.
   */
  private unwrapCollection(label: string, body: Uint8Array): unknown {
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new PostmanRequestFailedException(label, 'the body is not JSON');
    }
    if (typeof parsed !== 'object' || parsed === null || !('collection' in parsed)) {
      throw new PostmanRequestFailedException(label, 'the body has no collection');
    }
    return parsed.collection;
  }

  /**
   * @param label - the request, for the refusal.
   * @param first - the first schema error, whose path and message hold no value.
   * @returns the refusal for a body that is not the expected shape.
   */
  private shapeFailure(
    label: string,
    first: ErrorObject | undefined,
  ): PostmanRequestFailedException {
    return new PostmanRequestFailedException(
      label,
      `the body is not the expected shape (/collection${first?.instancePath ?? ''} ${first?.message ?? 'is invalid'})`,
    );
  }
}
