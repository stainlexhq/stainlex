import type { JsonValue } from '@stainlex/config';
import { describe, expect, it } from 'vitest';

import { PostmanAccessDeniedException } from '../exceptions/postman-access-denied.exception.js';
import { PostmanApiKeyMissingException } from '../exceptions/postman-api-key-missing.exception.js';
import { PostmanCollectionNotFoundException } from '../exceptions/postman-collection-not-found.exception.js';
import { PostmanRateLimitedException } from '../exceptions/postman-rate-limited.exception.js';
import { PostmanRequestFailedException } from '../exceptions/postman-request-failed.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import { PostmanApiClient } from './postman-api-client.service.js';
import {
  RecordingTimer,
  ScriptedRequester,
  sentinelApiKey,
  type IScriptedAnswer,
} from './postman-api-client.spec-support.js';

const collectionUid = '123-abc';
const remoteCollection = {
  info: { _postman_id: 'abc', name: 'Cards', uid: collectionUid },
  item: [
    { id: 'i1', name: 'List', request: { method: 'GET', url: { path: ['cards'] } }, extra: 1 },
  ],
  variable: [{ key: 'baseUrl', value: 'x' }],
};
const localCollection: IPostmanCollection = {
  info: {
    _postman_id: 'abc',
    name: 'Cards',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  item: [
    {
      id: 'i1',
      name: 'Folder',
      item: [{ id: 'i2', name: 'List', request: { method: 'GET', url: 'https://x' } }],
    },
  ],
};

/** A client over scripted answers, with the requester and timer for inspection. */
function build(answers: IScriptedAnswer[]): {
  client: PostmanApiClient;
  requester: ScriptedRequester;
  timer: RecordingTimer;
} {
  const requester = new ScriptedRequester(answers);
  const timer = new RecordingTimer();
  const client = new PostmanApiClient(requester, timer, {
    baseUrl: 'https://api.postman.test/',
    apiKey: sentinelApiKey,
  });
  return { client, requester, timer };
}

/** Awaits a promise that must reject and returns its rejection. */
async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('expected a rejection');
}

describe('PostmanApiClient', () => {
  it('sends the key in x-api-key and nowhere else', async () => {
    const { client, requester } = build([{ status: 200, json: { collection: remoteCollection } }]);
    await client.readCollection(collectionUid);
    const request = requester.sentRequest(0);
    expect(request.headers['x-api-key']).toBe(sentinelApiKey);
    expect(request.url).toBe(`https://api.postman.test/collections/${collectionUid}`);
    expect(request.allowedHosts).toEqual([]);
    const { headers, ...rest } = request;
    const otherHeaders = { ...headers, 'x-api-key': '' };
    expect(JSON.stringify({ rest, otherHeaders })).not.toContain(sentinelApiKey);
  });

  it('never puts the API key in a message', async () => {
    const statuses = [400, 401, 403, 404, 429, 500];
    const failures = await Promise.all(
      statuses.map((status) =>
        rejection(
          build([
            { status, headers: { 'retry-after': '120' }, json: { error: { name: 'boom' } } },
          ]).client.replaceCollection(collectionUid, localCollection),
        ),
      ),
    );
    const missing = new PostmanApiKeyMissingException('POSTMAN_API_KEY');
    for (const failure of [...failures, missing]) {
      expect(failure.message).not.toContain(sentinelApiKey);
      expect(JSON.stringify(failure)).not.toContain(sentinelApiKey);
    }
    expect(missing.exitCode).toBe(2);
  });

  it('maps 401 and 403 to Postman/AccessDenied', async () => {
    for (const status of [401, 403]) {
      const failure = await rejection(build([{ status }]).client.readCollection(collectionUid));
      expect(failure).toBeInstanceOf(PostmanAccessDeniedException);
      expect(failure).toMatchObject({ code: 'Postman/AccessDenied', exitCode: 1 });
    }
  });

  it('maps a not-found 400 and a 404 to Postman/CollectionNotFound', async () => {
    const answers: IScriptedAnswer[] = [
      { status: 404 },
      { status: 400, json: { error: { name: 'collectionNotFoundError' } } },
      { status: 400, json: { error: { title: 'Collection not found' } } },
    ];
    for (const answer of answers) {
      const failure = await rejection(build([answer]).client.readCollection(collectionUid));
      expect(failure).toBeInstanceOf(PostmanCollectionNotFoundException);
      expect(failure.message).toContain('--create --workspace');
    }
    const other = await rejection(
      build([
        { status: 400, json: { error: { name: 'malformedRequestError' } } },
      ]).client.readCollection(collectionUid),
    );
    expect(other).toBeInstanceOf(PostmanRequestFailedException);
    expect(other.message).toContain('malformedRequestError');
  });

  it('retries a 429 at most twice, waiting Retry-After', async () => {
    const limited: IScriptedAnswer = {
      status: 429,
      headers: { 'retry-after': '7' },
      json: { error: { name: 'rateLimited' } },
    };
    const ok: IScriptedAnswer = { status: 200, json: { collection: remoteCollection } };
    const recovering = build([limited, limited, ok]);
    await recovering.client.readCollection(collectionUid);
    expect(recovering.timer.waits).toEqual([7000, 7000]);
    expect(recovering.requester.requests).toHaveLength(3);

    const stuck = build([limited]);
    const failure = await rejection(stuck.client.readCollection(collectionUid));
    expect(failure).toBeInstanceOf(PostmanRateLimitedException);
    expect(stuck.requester.requests).toHaveLength(3);

    const noHeader = build([{ status: 429 }, ok]);
    await noHeader.client.readCollection(collectionUid);
    expect(noHeader.timer.waits).toEqual([60_000]);

    const blank = build([{ status: 429, headers: { 'retry-after': '  ' } }, ok]);
    await blank.client.readCollection(collectionUid);
    expect(blank.timer.waits).toEqual([60_000]);

    const tooLong = build([{ status: 429, headers: { 'retry-after': '61' } }]);
    await rejection(tooLong.client.readCollection(collectionUid));
    expect(tooLong.requester.requests).toHaveLength(1);
  });

  it('never retries an exhausted monthly quota', async () => {
    const answers: IScriptedAnswer[] = [
      {
        status: 429,
        headers: { 'retry-after': '1' },
        json: { error: { name: 'serviceLimitExhausted' } },
      },
      { status: 429, headers: { 'retry-after': '1', 'ratelimit-remaining-month': '0' } },
    ];
    for (const answer of answers) {
      const { client, requester, timer } = build([answer]);
      const failure = await rejection(client.readCollection(collectionUid));
      expect(failure).toBeInstanceOf(PostmanRateLimitedException);
      expect(failure.message).toContain('monthly');
      expect(requester.requests).toHaveLength(1);
      expect(timer.waits).toEqual([]);
    }
  });

  it('refuses a collection over 100 MB before sending', async () => {
    const { client, requester } = build([{ status: 200 }]);
    const huge: IPostmanCollection = {
      ...localCollection,
      info: { ...localCollection.info, name: 'x'.repeat(101 * 1024 * 1024) },
    };
    const failure = await rejection(client.replaceCollection(collectionUid, huge));
    expect(failure).toBeInstanceOf(PostmanRequestFailedException);
    expect(failure.message).toContain('bytes');
    expect(requester.requests).toHaveLength(0);
  });

  it('narrows the GET body', async () => {
    const { client } = build([{ status: 200, json: { collection: remoteCollection } }]);
    const remote = await client.readCollection(collectionUid);
    expect(remote.info.name).toBe('Cards');
    expect(remote.item[0]).toMatchObject({ id: 'i1', extra: 1 });
    expect(remote).toMatchObject({ variable: [{ key: 'baseUrl' }] });

    const badBodies: JsonValue[] = [{ collection: { info: { name: 'x' } } }, { nope: 1 }];
    for (const json of badBodies) {
      const failure = await rejection(
        build([{ status: 200, json }]).client.readCollection(collectionUid),
      );
      expect(failure).toBeInstanceOf(PostmanRequestFailedException);
    }
  });

  it('creates in the named workspace with every ID removed', async () => {
    const { client, requester } = build([
      { status: 200, json: { collection: { id: 'n1', uid: '9-n1', name: 'Cards' } } },
    ]);
    await client.createCollection('ws 1', localCollection);
    const request = requester.sentRequest(0);
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.postman.test/collections?workspace=ws%201');
    const sent = new TextDecoder().decode(request.body ?? new Uint8Array());
    expect(sent).not.toMatch(/"(_postman_)?id"/);
    expect(sent).toContain('"List"');
  });

  it('reads the new UID from the answer', async () => {
    const withUid = build([{ status: 200, json: { collection: { id: 'n1', uid: '9-n1' } } }]);
    expect(await withUid.client.createCollection('w', localCollection)).toEqual({
      id: 'n1',
      uid: '9-n1',
    });
    const withoutUid = build([{ status: 200, json: { collection: { id: 'n1' } } }]);
    expect(await withoutUid.client.createCollection('w', localCollection)).toEqual({
      id: 'n1',
      uid: 'n1',
    });
    const failure = await rejection(
      build([{ status: 404 }]).client.createCollection('w', localCollection),
    );
    expect(failure).toBeInstanceOf(PostmanRequestFailedException);
  });

  it('sends a replace as a PUT of { collection } and names a failed request without its body', async () => {
    const { client, requester } = build([{ status: 200 }]);
    await client.replaceCollection(collectionUid, localCollection);
    expect(requester.sentRequest(0).method).toBe('PUT');
    expect(
      JSON.parse(new TextDecoder().decode(requester.sentRequest(0).body ?? new Uint8Array())),
    ).toEqual({ collection: localCollection });
    const failed = await rejection(
      build([{ status: 500, json: { secret: 'body' } }]).client.readCollection(collectionUid),
    );
    expect(failed.message).toBe(
      `The Postman request GET /collections/${collectionUid} failed: status 500.`,
    );
  });

  it("cuts Postman's error name to 80 characters in a message (fix round 1)", async () => {
    const longName = `x${'y'.repeat(200)}`;
    const failure = await rejection(
      build([{ status: 500, json: { error: { name: longName } } }]).client.readCollection(
        collectionUid,
      ),
    );

    expect(failure.message).toContain(longName.slice(0, 80));
    expect(failure.message).not.toContain(longName.slice(0, 81));
  });
});
