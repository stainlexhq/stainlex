import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { JsonValue } from '@stainlex/config';
import type { IHttpRequester, IMonitorHttpExchange, IMonitorHttpRequest } from '@stainlex/monitor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as postmanApiConstants from '../constants/postman-api.constant.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanMergeOutcome } from '../interfaces/i-postman-merge-outcome.js';
import type { IPostmanPushRequest } from '../interfaces/i-postman-push-request.js';
import { PostmanCollectionSchemaService } from './postman-collection-schema.service.js';
import { PostmanPushService } from './postman-push.service.js';

/** The key every spec sends; it must reach the `x-api-key` header and nothing else. */
const sentinelApiKey = 'PMAK-push-sentinel-42';

/** The schema URL of a v2.1 collection. */
const v21Schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

/** The collection the specs write as the file `generate` wrote. */
const localCollection: IPostmanCollection = {
  info: { _postman_id: 'local-id', name: 'Acme', schema: v21Schema },
  item: [
    {
      name: 'pets',
      item: [
        { name: 'pets.list', request: { method: 'GET', url: '{{baseUrl}}/pets' } },
        { name: 'pets.create', request: { method: 'POST', url: '{{baseUrl}}/pets' } },
      ],
    },
  ],
};

/** One answer of the fake API: a status and a JSON body. */
interface IFakeAnswer {
  status: number;
  json: JsonValue;
}

/** An in-memory Postman API: answers by method, records every request; no socket is opened. */
class FakePostmanApi implements IHttpRequester {
  readonly requests: IMonitorHttpRequest[] = [];

  constructor(private readonly answers: Readonly<Record<string, IFakeAnswer>>) {}

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.requests.push(request);
    const answer = this.answers[request.method] ?? { status: 500, json: { error: { name: 'x' } } };
    return Promise.resolve({
      status: answer.status,
      headers: {},
      body: new TextEncoder().encode(JSON.stringify(answer.json)),
      timeMs: 1,
      failure: null,
    });
  }

  /** The methods sent, in order. */
  get methods(): string[] {
    return this.requests.map((request) => request.method);
  }
}

/** A merge that answers a fixed outcome and records that it ran. */
class FakeMerge {
  calls = 0;

  constructor(private readonly isChanged: boolean) {}

  merge(local: IPostmanCollection): IPostmanMergeOutcome {
    this.calls += 1;
    return {
      body: local,
      added: ['pets.create'],
      changed: [],
      removed: [],
      kept: ['legacy.ping'],
      unchangedCount: this.isChanged ? 1 : 2,
      isChanged: this.isChanged,
      isCollectionChanged: false,
      diagnostics: [],
    };
  }
}

const foundApi = (): FakePostmanApi =>
  new FakePostmanApi({
    GET: {
      status: 200,
      json: { collection: { info: { _postman_id: 'remote-id', name: 'Acme' }, item: [] } },
    },
    PUT: {
      status: 200,
      json: { collection: { info: { _postman_id: 'remote-id', name: 'Acme' }, item: [] } },
    },
    POST: { status: 200, json: { collection: { id: 'new-id', uid: '12-new-id' } } },
  });

const missingApi = (): FakePostmanApi =>
  new FakePostmanApi({
    GET: { status: 404, json: { error: { name: 'instanceNotFoundError' } } },
    POST: { status: 200, json: { collection: { id: 'new-id', uid: '12-new-id' } } },
  });

describe('PostmanPushService (F49, task 1412)', () => {
  let outputDirectory: string;

  beforeEach(async () => {
    outputDirectory = await mkdtemp(join(tmpdir(), 'stainlex-push-'));
  });

  afterEach(async () => {
    await rm(outputDirectory, { recursive: true, force: true });
  });

  /** A request for the temporary `--out`, updating `12-abc` with the sentinel key. */
  const requestOf = (overrides: Partial<IPostmanPushRequest> = {}): IPostmanPushRequest => ({
    startDirectory: outputDirectory,
    outputDirectory: '.',
    collectionUid: '12-abc',
    workspaceId: null,
    apiUrl: 'https://api.postman.test',
    apiKeyVariable: 'POSTMAN_API_KEY',
    apiKey: sentinelApiKey,
    isPruning: false,
    isDryRun: false,
    ...overrides,
  });

  const writeCollection = (
    name: string,
    content = JSON.stringify(localCollection),
  ): Promise<void> => writeFile(join(outputDirectory, name), content, 'utf8');

  const serviceOver = (api: FakePostmanApi, merge = new FakeMerge(true)): PostmanPushService =>
    new PostmanPushService(
      api,
      { wait: () => Promise.resolve() },
      new PostmanCollectionSchemaService(),
      merge,
    );

  it('exits 2 with no key, before any request', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = foundApi();

    await expect(serviceOver(api).push(requestOf({ apiKey: null }))).rejects.toMatchObject({
      code: 'Postman/ApiKeyMissing',
      exitCode: 2,
    });
    await expect(serviceOver(api).push(requestOf({ apiKey: '' }))).rejects.toMatchObject({
      exitCode: 2,
    });
    expect(api.requests).toEqual([]);
  });

  it('refuses with Postman/CollectionFileMissing and names generate', async () => {
    const api = foundApi();
    const missing = serviceOver(api).push(requestOf({ outputDirectory: 'postman/' }));

    await expect(missing).rejects.toMatchObject({
      code: 'Postman/CollectionFileMissing',
      exitCode: 2,
    });
    await expect(missing).rejects.toThrow('No collection file in postman/');
    await expect(missing).rejects.toThrow('stainlex postman generate');
    expect(api.requests).toEqual([]);
  });

  it('exits 2 naming the files when --out holds two collections', async () => {
    await writeCollection('b.postman_collection.json');
    await writeCollection('a.postman_collection.json');
    await writeCollection('a.production.postman_environment.json', '{}');
    const api = foundApi();
    const ambiguous = serviceOver(api).push(requestOf());

    await expect(ambiguous).rejects.toMatchObject({
      code: 'stainlex.postmanCollectionFile',
      exitCode: 2,
    });
    await expect(ambiguous).rejects.toThrow('a.postman_collection.json, b.postman_collection.json');
    expect(api.requests).toEqual([]);
  });

  it('refuses a file that fails the v2.1 schema before any request', async () => {
    await writeCollection('acme.postman_collection.json', JSON.stringify({ item: [] }));
    const api = foundApi();

    await expect(serviceOver(api).push(requestOf())).rejects.toMatchObject({
      code: 'Postman/CollectionFileInvalid',
      exitCode: 1,
    });
    await writeCollection('acme.postman_collection.json', '{ not json');
    await expect(serviceOver(api).push(requestOf())).rejects.toMatchObject({
      code: 'Postman/CollectionFileInvalid',
    });
    expect(api.requests).toEqual([]);
  });

  it('reads, merges and replaces the collection, the key only in x-api-key', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = foundApi();

    const outcome = await serviceOver(api).push(requestOf({ isPruning: true }));

    expect(api.methods).toEqual(['GET', 'PUT']);
    expect(api.requests[0]?.url).toBe('https://api.postman.test/collections/12-abc');
    expect(outcome).toMatchObject({
      collectionUid: '12-abc',
      added: ['pets.create'],
      kept: ['legacy.ping'],
      isChanged: true,
      created: null,
    });
    for (const request of api.requests) {
      expect(request.headers['x-api-key']).toBe(sentinelApiKey);
      expect(request.url).not.toContain(sentinelApiKey);
      expect(new TextDecoder().decode(request.body ?? new Uint8Array())).not.toContain(
        sentinelApiKey,
      );
    }
  });

  it('sends no PUT when nothing changed', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = foundApi();

    const outcome = await serviceOver(api, new FakeMerge(false)).push(requestOf());

    expect(api.methods).toEqual(['GET']);
    expect(outcome.isChanged).toBe(false);
  });

  it('sends one GET and no PUT or POST with --dry-run', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = foundApi();
    const merge = new FakeMerge(true);

    const outcome = await serviceOver(api, merge).push(requestOf({ isDryRun: true }));

    expect(api.methods).toEqual(['GET']);
    expect(merge.calls).toBe(1);
    expect(outcome.added).toEqual(['pets.create']);

    const missing = missingApi();
    const wouldCreate = await serviceOver(missing).push(
      requestOf({ isDryRun: true, workspaceId: 'ws-1' }),
    );

    expect(missing.methods).toEqual(['GET']);
    expect(wouldCreate).toMatchObject({ created: null, workspaceId: 'ws-1', collectionUid: null });
  });

  it('exits 1 with Postman/CollectionNotFound naming both fixes', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = missingApi();
    const notFound = serviceOver(api).push(requestOf());

    await expect(notFound).rejects.toMatchObject({
      code: 'Postman/CollectionNotFound',
      exitCode: 1,
    });
    await expect(notFound).rejects.toThrow('import the generated file');
    await expect(notFound).rejects.toThrow('--create --workspace');
    expect(api.methods).not.toContain('POST');
  });

  it('creates a missing collection with --create and reports its UID', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = missingApi();

    const outcome = await serviceOver(api).push(requestOf({ workspaceId: 'ws-1' }));

    expect(api.methods).toEqual(['GET', 'POST']);
    expect(api.requests[1]?.url).toBe('https://api.postman.test/collections?workspace=ws-1');
    expect(outcome).toMatchObject({
      collectionUid: '12-new-id',
      created: { id: 'new-id', uid: '12-new-id' },
      workspaceId: 'ws-1',
      added: ['pets.list', 'pets.create'],
    });
  });

  it('creates without a GET when there is no collection UID', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = missingApi();
    const merge = new FakeMerge(true);

    const outcome = await serviceOver(api, merge).push(
      requestOf({ collectionUid: null, workspaceId: 'ws-1' }),
    );

    expect(api.methods).toEqual(['POST']);
    expect(merge.calls).toBe(0);
    expect(outcome.created?.uid).toBe('12-new-id');
  });

  it('reads a nonexistent --out, or one that is a file, as no collection file (fix round 1, m4)', async () => {
    await writeCollection('not-a-directory', '{}');
    const api = foundApi();

    for (const out of ['missing/deeper', 'not-a-directory']) {
      await expect(
        serviceOver(api).push(requestOf({ outputDirectory: out })),
      ).rejects.toMatchObject({ code: 'Postman/CollectionFileMissing', exitCode: 2 });
    }
    expect(api.requests).toEqual([]);
  });

  it('refuses a collection file over the 100 MB cap before any request (fix round 1, m4)', async () => {
    await writeCollection('acme.postman_collection.json');
    const api = foundApi();
    vi.resetModules();
    vi.doMock('../constants/postman-api.constant.js', async (importOriginal) => ({
      ...(await importOriginal<typeof postmanApiConstants>()),
      postmanApiMaxCollectionBytes: 16,
    }));
    try {
      const { PostmanPushService: CappedPushService } = await import('./postman-push.service.js');
      const capped = new CappedPushService(
        api,
        { wait: (): Promise<void> => Promise.resolve() },
        new PostmanCollectionSchemaService(),
        new FakeMerge(true),
      );

      const refusal = capped.push(requestOf());

      await expect(refusal).rejects.toMatchObject({
        code: 'Postman/CollectionFileInvalid',
        exitCode: 1,
      });
      await expect(refusal).rejects.toThrow("over Postman's limit of 16 bytes");
      expect(api.requests).toEqual([]);
    } finally {
      vi.doUnmock('../constants/postman-api.constant.js');
      vi.resetModules();
    }
  });
});
