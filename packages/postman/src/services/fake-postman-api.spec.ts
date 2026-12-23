import { NodeHttpRequester } from '@stainlex/monitor';
import { FakeClock, LoopbackOnlyHttpRequester } from '@stainlex/monitor/test-support';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  IFakePostmanErrorAnswer,
  IFakePostmanIdentityAnswer,
  IFakePostmanReadAnswer,
} from '../interfaces/i-fake-postman-answer.js';
import type { IFakePostmanReply } from '../interfaces/i-fake-postman-reply.js';
import type { TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import {
  FakePostmanApi,
  fakePostmanDefaultWorkspace,
  rateLimitedFailure,
} from './fake-postman-api.spec-support.js';

const apiKey = 'fake-key-for-specs';
const collection: IPostmanCollection = {
  info: {
    name: 'cards',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  item: [
    {
      name: 'cards',
      item: [{ name: 'list', request: { method: 'GET', url: { path: ['cards'] } } }],
    },
  ],
};

let api: FakePostmanApi;
let baseUrl: string;
const requester = new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock()));

/**
 * Collects the IDs of items and their children, depth first.
 *
 * @param items - the folders and requests.
 * @returns every ID, in order; an item without one is skipped.
 */
function collectIds(items: readonly TPostmanItem[]): string[] {
  return items.flatMap((item) => [
    ...(item.id === undefined ? [] : [item.id]),
    ...('item' in item ? collectIds(item.item) : []),
  ]);
}

/**
 * Sends one request to the fake through the loopback-only requester.
 *
 * @param method - the HTTP method.
 * @param path - the path and query.
 * @param body - the JSON body, if any.
 * @param key - the `X-API-Key` to send.
 * @typeParam TReply - the shape of the JSON the caller expects.
 * @returns the status, the headers and the parsed JSON body.
 */
async function call<TReply>(
  method: string,
  path: string,
  body: IPostmanCollection | null = null,
  key: string = apiKey,
): Promise<IFakePostmanReply<TReply>> {
  const exchange = await requester.send(
    {
      method,
      url: `${baseUrl}${path}`,
      headers: { 'x-api-key': key, 'content-type': 'application/json' },
      body: body === null ? null : new TextEncoder().encode(JSON.stringify({ collection: body })),
      timeoutMs: 5000,
      allowedHosts: [],
    },
    new AbortController().signal,
  );
  if (exchange.failure !== null) {
    throw new Error('The fake answered no response.');
  }
  return {
    status: exchange.status,
    retryAfter: exchange.headers['retry-after'],
    // The fake's answers are JSON of the shape each caller names; a spec asserts it.
    json: JSON.parse(new TextDecoder().decode(exchange.body)) as TReply,
  };
}

describe('the fake Postman API', () => {
  beforeEach(async () => {
    api = new FakePostmanApi(apiKey);
    baseUrl = await api.start();
  });

  afterEach(async () => {
    await api.stop();
  });

  it('creates a collection in the workspace, assigns its UID and IDs, and serves it back', async () => {
    const created = await call<IFakePostmanIdentityAnswer>(
      'POST',
      '/collections?workspace=w1',
      collection,
    );
    const { uid } = created.json.collection;
    expect(created.status).toBe(200);
    expect(api.listCollectionUids('w1')).toEqual([uid]);
    const read = await call<IFakePostmanReadAnswer>('GET', `/collections/${uid}`);
    expect(read.status).toBe(200);
    expect(read.json.collection.info).toMatchObject({ name: 'cards', uid });
    expect(collectIds(read.json.collection.item)).toHaveLength(2);
    expect(collectIds(read.json.collection.item).every((id) => /^[0-9a-f-]{36}$/u.test(id))).toBe(
      true,
    );
    expect(api.requests[0]).toEqual({ method: 'POST', path: '/collections', workspace: 'w1' });
  });

  it('puts a collection in the default workspace when none is named', async () => {
    await call<IFakePostmanIdentityAnswer>('POST', '/collections', collection);
    expect(api.listCollectionUids(fakePostmanDefaultWorkspace)).toHaveLength(1);
  });

  it('replaces a collection on PUT and keeps the IDs the body carries', async () => {
    const uid = api.seedCollection('w1', structuredClone(collection));
    const stored = (await call<IFakePostmanReadAnswer>('GET', `/collections/${uid}`)).json
      .collection;
    stored.info.name = 'renamed';
    stored.item.push({ name: 'added', request: { method: 'GET' } });
    const put = await call<IFakePostmanIdentityAnswer>('PUT', `/collections/${uid}`, stored);
    expect(put.status).toBe(200);
    const read = (await call<IFakePostmanReadAnswer>('GET', `/collections/${uid}`)).json.collection;
    expect(read.info.name).toBe('renamed');
    expect(collectIds(read.item)).toEqual([
      ...collectIds(stored.item.slice(0, 1)),
      expect.any(String),
    ]);
  });

  it('answers a missing collection with 400, or 404 when told to', async () => {
    const missing = await call<IFakePostmanErrorAnswer>('GET', '/collections/1000001-nothing');
    expect(missing.status).toBe(400);
    expect(missing.json.error.name).toBe('collectionNotFoundError');
    const other = new FakePostmanApi(apiKey, 404);
    baseUrl = await other.start();
    expect(
      (await call<IFakePostmanErrorAnswer>('PUT', '/collections/1000001-nothing', collection))
        .status,
    ).toBe(404);
    await other.stop();
  });

  it('answers 400 for a body whose info is null', async () => {
    // A body the typed collection cannot express: the fake must reject it, not hang the request.
    const malformed = JSON.parse('{"info":null,"item":[]}') as IPostmanCollection;
    const created = await call<IFakePostmanErrorAnswer>(
      'POST',
      '/collections?workspace=w1',
      malformed,
    );
    expect(created.status).toBe(400);
    expect(created.json.error.name).toBe('malformedRequestError');
  });

  it('answers 401 for a wrong key and never records the key', async () => {
    const denied = await call<IFakePostmanErrorAnswer>('GET', '/collections/x', null, 'wrong-key');
    expect(denied.status).toBe(401);
    expect(JSON.stringify(api.requests)).not.toContain('wrong-key');
  });

  it('answers one scripted 429 with Retry-After, then serves normally', async () => {
    const uid = api.seedCollection('w1', structuredClone(collection));
    api.scriptFailures('GET', rateLimitedFailure(1));
    const limited = await call<IFakePostmanErrorAnswer>('GET', `/collections/${uid}`);
    expect(limited.status).toBe(429);
    expect(limited.retryAfter).toBe('1');
    expect(limited.json.error.name).toBe('rateLimited');
    expect((await call<IFakePostmanReadAnswer>('GET', `/collections/${uid}`)).status).toBe(200);
  });
});
