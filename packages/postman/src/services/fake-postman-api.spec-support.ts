import { text } from 'node:stream/consumers';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { JsonValue } from '@stainlex/config';

import type { IFakePostmanCollectionBody } from '../interfaces/i-fake-postman-collection-body.js';
import type { IFakePostmanFailure } from '../interfaces/i-fake-postman-failure.js';
import type { IFakePostmanRequestRecord } from '../interfaces/i-fake-postman-request-record.js';
import type {
  IFakePostmanReadAnswer,
  TFakePostmanAnswer,
} from '../interfaces/i-fake-postman-answer.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { TPostmanItem } from '../interfaces/i-postman-folder.js';
import { toPostmanStoredField } from './fake-postman-normalisation.spec-support.js';

/** The workspace a `POST /collections` without `?workspace=` lands in, as Postman's oldest personal workspace does. */
export const fakePostmanDefaultWorkspace = 'default-personal-workspace';

/** The owner part of every UID the fake assigns: `<owner>-<collection id>`. */
const fakeOwnerId = '1000001';
/** The shape of a path the fake serves: `/collections` or `/collections/<uid>`. */
const collectionsPathPattern = /^\/collections(?:\/([^/]+))?$/u;

/**
 * Builds the 429 of a rate limit that clears: Postman's `rateLimited` with `Retry-After` in seconds.
 *
 * @param retryAfterSeconds - the wait the `Retry-After` header names.
 * @returns the failure to script.
 */
export function rateLimitedFailure(retryAfterSeconds: number): IFakePostmanFailure {
  return {
    status: 429,
    headers: { 'retry-after': String(retryAfterSeconds) },
    errorName: 'rateLimited',
    message: 'Rate limit exceeded. Please retry after the time in the Retry-After header.',
  };
}

/**
 * Builds the 429 of an exhausted monthly quota: Postman's `serviceLimitExhausted`, which no wait clears.
 *
 * @returns the failure to script.
 */
export function serviceLimitExhaustedFailure(): IFakePostmanFailure {
  return {
    status: 429,
    headers: { 'ratelimit-remaining-month': '0' },
    errorName: 'serviceLimitExhausted',
    message: 'The monthly API call limit of the plan is used up.',
  };
}

/**
 * Builds a 403: the key is valid but has no access to the collection.
 *
 * @returns the failure to script.
 */
export function forbiddenFailure(): IFakePostmanFailure {
  return {
    status: 403,
    headers: {},
    errorName: 'forbiddenError',
    message: 'You do not have permission to perform this action.',
  };
}

/**
 * Builds a 500, Postman's own fault.
 *
 * @returns the failure to script.
 */
export function serverErrorFailure(): IFakePostmanFailure {
  return {
    status: 500,
    headers: {},
    errorName: 'serverError',
    message: 'Something went wrong on the server.',
  };
}

/**
 * A loopback stand-in for the Postman collection API (F49 design 2, §8), for specs that push a collection.
 *
 * @remarks
 * Serves `GET` and `PUT /collections/{uid}` and `POST /collections?workspace=` on `127.0.0.1`, keeping the
 * collections per workspace in memory. Every request must carry the configured `X-API-Key` or it is answered 401.
 * `GET` answers in the form the real API normalises a collection to (task 1416): see `toPostmanStoredField`.
 * `POST` and `PUT` give every folder and request an ID the collection lacks, and `POST` assigns the UID, as Postman
 * does; IDs and UIDs count up, so a run is reproducible. Failures scripted with `scriptFailures` are answered, in
 * order, to the next requests of a method. The key is never recorded.
 */
export class FakePostmanApi {
  private readonly workspaces = new Map<string, Map<string, IPostmanCollection>>();
  private readonly scriptedFailures = new Map<string, IFakePostmanFailure[]>();
  private readonly receivedRequests: IFakePostmanRequestRecord[] = [];
  private readonly server: Server = createServer((request, response) => {
    void this.serve(request, response);
  });
  private idCounter = 0;

  /**
   * @param apiKey - the key every request must send in `X-API-Key`.
   * @param notFoundStatus - how a missing collection is answered: Postman documents a 400, and also sends a 404.
   */
  constructor(
    private readonly apiKey: string,
    private readonly notFoundStatus: 400 | 404 = 400,
  ) {}

  /**
   * Starts listening on a free loopback port.
   *
   * @returns the base URL to pass as `--api-url`, without a trailing slash.
   */
  async start(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
    const address = this.server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('The fake Postman API is not listening on a TCP port.');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  /** Stops listening and drops every open connection. */
  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  /**
   * Stores a collection as if the team had imported it, under a UID the fake assigns.
   *
   * @param workspaceId - the workspace that holds it.
   * @param collection - the collection.
   * @returns the UID that reads and replaces it.
   */
  seedCollection(workspaceId: string, collection: IPostmanCollection): string {
    return this.storeNewCollection(workspaceId, collection);
  }

  /**
   * Scripts failures: each answers the next request of `method`, in order, before the fake serves normally again.
   *
   * @param method - the HTTP method the failures answer, upper case.
   * @param failures - the failures, first answered first.
   */
  scriptFailures(method: string, ...failures: IFakePostmanFailure[]): void {
    this.scriptedFailures.set(method, [...(this.scriptedFailures.get(method) ?? []), ...failures]);
  }

  /**
   * Reads a stored collection.
   *
   * @param uid - the collection's UID.
   * @returns the collection, or `undefined` when none has that UID.
   */
  findCollection(uid: string): IPostmanCollection | undefined {
    for (const collections of this.workspaces.values()) {
      const collection = collections.get(uid);
      if (collection !== undefined) {
        return collection;
      }
    }
    return undefined;
  }

  /**
   * Lists the UIDs a workspace holds.
   *
   * @param workspaceId - the workspace.
   * @returns its collections' UIDs, in creation order.
   */
  listCollectionUids(workspaceId: string): string[] {
    return [...(this.workspaces.get(workspaceId)?.keys() ?? [])];
  }

  /** The requests received so far, in order, without any credential. */
  get requests(): readonly IFakePostmanRequestRecord[] {
    return this.receivedRequests;
  }

  /**
   * Answers one request: records it, checks the key, plays a scripted failure, then serves the route.
   *
   * @param request - the incoming request.
   * @param response - the response to write.
   */
  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const method = request.method ?? 'GET';
    this.receivedRequests.push({
      method,
      path: url.pathname,
      workspace: url.searchParams.get('workspace'),
    });
    const body = await text(request);
    if (request.headers['x-api-key'] !== this.apiKey) {
      this.answerFailure(response, {
        status: 401,
        headers: {},
        errorName: 'AuthenticationError',
        message: 'Invalid API Key. Every request requires a valid API Key to be sent.',
      });
      return;
    }
    const scripted = this.scriptedFailures.get(method)?.shift();
    if (scripted !== undefined) {
      this.answerFailure(response, scripted);
      return;
    }
    this.serveRoute(method, url, body, response);
  }

  /**
   * Serves `POST /collections` and `GET` and `PUT /collections/{uid}`.
   *
   * @param method - the HTTP method.
   * @param url - the request URL.
   * @param body - the request body.
   * @param response - the response to write.
   */
  private serveRoute(method: string, url: URL, body: string, response: ServerResponse): void {
    const match = collectionsPathPattern.exec(url.pathname);
    const uid = match?.[1];
    if (match === null) {
      this.answerFailure(response, routeNotFoundFailure(method, url.pathname));
    } else if (uid === undefined && method === 'POST') {
      this.createCollection(url.searchParams.get('workspace'), body, response);
    } else if (uid !== undefined && (method === 'GET' || method === 'PUT')) {
      this.serveCollection(method, uid, body, response);
    } else {
      this.answerFailure(response, routeNotFoundFailure(method, url.pathname));
    }
  }

  /**
   * Serves `GET` and `PUT /collections/{uid}`.
   *
   * @param method - `GET` or `PUT`.
   * @param uid - the collection's UID.
   * @param body - the request body.
   * @param response - the response to write.
   */
  private serveCollection(
    method: string,
    uid: string,
    body: string,
    response: ServerResponse,
  ): void {
    const collection = this.findCollection(uid);
    if (collection === undefined) {
      this.answerFailure(response, {
        status: this.notFoundStatus,
        headers: {},
        errorName: 'collectionNotFoundError',
        message: 'Collection not found.',
      });
    } else if (method === 'GET') {
      answerStoredCollection(response, {
        collection: { ...collection, info: { ...collection.info, uid } },
      });
    } else {
      this.replaceCollection(uid, body, response);
    }
  }

  /**
   * Handles `POST /collections?workspace=`: stores the collection under a new UID.
   *
   * @param workspaceId - the `workspace` query parameter, or `null` for the default workspace.
   * @param body - the request body, `{ collection }`.
   * @param response - the response to write.
   */
  private createCollection(
    workspaceId: string | null,
    body: string,
    response: ServerResponse,
  ): void {
    const collection = parseCollectionBody(body);
    if (collection === null) {
      this.answerFailure(response, malformedBodyFailure());
      return;
    }
    const uid = this.storeNewCollection(workspaceId ?? fakePostmanDefaultWorkspace, collection);
    answerJson(response, 200, {
      collection: { id: uid.slice(fakeOwnerId.length + 1), name: collection.info.name, uid },
    });
  }

  /**
   * Handles `PUT /collections/{uid}`: replaces the stored collection, keeping the IDs it carries.
   *
   * @param uid - the collection's UID.
   * @param body - the request body, `{ collection }`.
   * @param response - the response to write.
   */
  private replaceCollection(uid: string, body: string, response: ServerResponse): void {
    const collection = parseCollectionBody(body);
    if (collection === null) {
      this.answerFailure(response, malformedBodyFailure());
      return;
    }
    const id = uid.slice(fakeOwnerId.length + 1);
    collection.info._postman_id = id;
    this.assignIds(collection.item, false);
    for (const collections of this.workspaces.values()) {
      if (collections.has(uid)) {
        collections.set(uid, collection);
      }
    }
    answerJson(response, 200, { collection: { id, name: collection.info.name, uid } });
  }

  /**
   * Stores a collection under a new UID, giving every folder and request a new ID, as Postman does on creation.
   *
   * @param workspaceId - the workspace that holds it.
   * @param collection - the collection.
   * @returns the new UID.
   */
  private storeNewCollection(workspaceId: string, collection: IPostmanCollection): string {
    const id = this.nextId();
    const uid = `${fakeOwnerId}-${id}`;
    collection.info._postman_id = id;
    this.assignIds(collection.item, true);
    const collections = this.workspaces.get(workspaceId) ?? new Map<string, IPostmanCollection>();
    collections.set(uid, collection);
    this.workspaces.set(workspaceId, collections);
    return uid;
  }

  /**
   * Gives items an ID, recursively.
   *
   * @param items - the folders and requests.
   * @param isOverwriting - whether to replace an ID the item has (a creation), or keep it (a replacement).
   */
  private assignIds(items: TPostmanItem[], isOverwriting: boolean): void {
    for (const item of items) {
      if (isOverwriting || item.id === undefined) {
        item.id = this.nextId();
      }
      if ('item' in item) {
        this.assignIds(item.item, isOverwriting);
      }
    }
  }

  /**
   * Returns the next ID: a UUID-shaped counter, so every run assigns the same ones.
   *
   * @returns the ID.
   */
  private nextId(): string {
    this.idCounter += 1;
    return `00000000-0000-4000-8000-${this.idCounter.toString(16).padStart(12, '0')}`;
  }

  /**
   * Writes a failure in Postman's error shape, `{ error: { name, message } }`.
   *
   * @param response - the response to write.
   * @param failure - the failure.
   */
  private answerFailure(response: ServerResponse, failure: IFakePostmanFailure): void {
    answerJson(
      response,
      failure.status,
      { error: { name: failure.errorName, message: failure.message } },
      failure.headers,
    );
  }
}

/**
 * Builds the 404 for a route the fake does not serve.
 *
 * @param method - the HTTP method.
 * @param path - the URL path.
 * @returns the failure.
 */
function routeNotFoundFailure(method: string, path: string): IFakePostmanFailure {
  return {
    status: 404,
    headers: {},
    errorName: 'routeNotFound',
    message: `${method} ${path} is not served by the fake.`,
  };
}

/**
 * Builds the 400 for a body that is not `{ collection }` with an `info` and an `item` list.
 *
 * @returns the failure.
 */
function malformedBodyFailure(): IFakePostmanFailure {
  return {
    status: 400,
    headers: {},
    errorName: 'malformedRequestError',
    message: 'The body must be { "collection": { "info": {}, "item": [] } }.',
  };
}

/**
 * Parses `{ collection }` and checks the two fields the fake relies on.
 *
 * @param body - the request body.
 * @returns the collection, or `null` when the body is not JSON or lacks `info` or `item`.
 */
function parseCollectionBody(body: string): IPostmanCollection | null {
  try {
    // `JSON.parse` is untyped; the checks below are the validation the cast relies on.
    const { collection } = JSON.parse(body) as IFakePostmanCollectionBody;
    if (!Array.isArray(collection?.item) || typeof collection.info !== 'object') {
      return null;
    }
    const { info } = collection;
    return info === null ? null : { ...collection, info };
  } catch {
    return null;
  }
}

/**
 * Writes a JSON answer.
 *
 * @param response - the response to write.
 * @param status - the HTTP status.
 * @param body - the document, serialised as JSON.
 * @param headers - further response headers.
 */
function answerJson(
  response: ServerResponse,
  status: number,
  body: TFakePostmanAnswer,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
}

/**
 * Writes a `GET` answer in the form the real Postman API normalises a stored collection to (task 1416), each field
 * rewritten by `toPostmanStoredField`.
 *
 * @param response - the response to write.
 * @param body - the collection read.
 */
function answerStoredCollection(response: ServerResponse, body: IFakePostmanReadAnswer): void {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(
    JSON.stringify(body, (key: string, value: JsonValue) => toPostmanStoredField(key, value)),
  );
}
