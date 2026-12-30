import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IGcsObjectWrite } from '../interfaces/i-gcs-object-write.js';
import { gcsReadAttempts } from '../constants/gcp-endpoint.constant.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { createGcsClient } from './gcs.spec-support.js';
import type { JsonApiGcsObjectClient } from './json-api.gcs-object-client.js';

/** Bytes that are not UTF-8 text, with line ends at both edges, where a multipart body could lose them. */
const logoBytes = new Uint8Array([0x0d, 0x0a, 0x89, 0x50, 0x00, 0xff, 0x0d, 0x0a]);

const logo: IGcsObjectWrite = {
  bucket: 'site',
  name: 'assets/logo.png',
  body: logoBytes,
  contentType: 'image/png',
  cacheControl: 'public, max-age=30',
  ifGenerationMatch: '0',
};

describe('JsonApiGcsObjectClient publishing (F50, task 1730)', () => {
  let server: FakeGcsServer;
  let origin: string;
  let client: JsonApiGcsObjectClient;

  beforeEach(async () => {
    server = new FakeGcsServer();
    origin = await server.start();
    client = createGcsClient(origin);
  });

  afterEach(async () => {
    await server.stop();
  });

  it('writes bytes with a cache header and a condition', async () => {
    const created = await client.write(logo);

    expect(created).toEqual({
      isWritten: true,
      isPreconditionFailed: false,
      problem: null,
      generation: '1',
    });
    expect(server.objectOf('site', 'assets/logo.png')).toEqual({
      bytes: Buffer.from(logoBytes),
      contentType: 'image/png',
      cacheControl: 'public, max-age=30',
      generation: 1,
    });

    const refused = await client.write(logo);
    expect(refused.isPreconditionFailed).toBe(true);
    expect(refused.generation).toBeNull();

    const replaced = await client.write({ ...logo, ifGenerationMatch: created.generation });
    expect(replaced.generation).toBe('2');
  });

  it('writes bytes without a cache header as they are', async () => {
    await client.write({ ...logo, cacheControl: undefined });

    expect(server.objectOf('site', 'assets/logo.png')).toEqual({
      bytes: Buffer.from(logoBytes),
      contentType: 'image/png',
      cacheControl: null,
      generation: 1,
    });
    expect(server.requests[0]?.query.get('uploadType')).toBe('media');
  });

  it('lists keys with their entity tags across pages', async () => {
    server.listPageSize = 2;
    for (const name of ['c', 'a', 'b', 'd', 'e']) {
      server.seed('site', name, name);
    }

    expect(await client.listObjects('site', '')).toEqual([
      {
        name: 'a',
        generation: '2',
        modifiedAt: new Date('2026-12-28T10:00:02.000Z'),
        sizeBytes: 1,
      },
      {
        name: 'b',
        generation: '3',
        modifiedAt: new Date('2026-12-28T10:00:03.000Z'),
        sizeBytes: 1,
      },
      {
        name: 'c',
        generation: '1',
        modifiedAt: new Date('2026-12-28T10:00:01.000Z'),
        sizeBytes: 1,
      },
      {
        name: 'd',
        generation: '4',
        modifiedAt: new Date('2026-12-28T10:00:04.000Z'),
        sizeBytes: 1,
      },
      {
        name: 'e',
        generation: '5',
        modifiedAt: new Date('2026-12-28T10:00:05.000Z'),
        sizeBytes: 1,
      },
    ]);
    expect(server.requests).toHaveLength(3);
    expect(await client.list('site', '')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it.each([null, 'yesterday'])(
    'refuses a listing with %s as a modification time',
    async (updated) => {
      server.seed('site', 'a', 'a');
      server.listedUpdatedOverride = { updated };

      await expect(client.listObjects('site', '')).rejects.toThrow(
        'Cloud Storage listed an object without a generation, a modification time or a size',
      );
      expect(await client.list('site', '')).toEqual(['a']);
    },
  );

  it.each([
    ['replaced', { text: 'new', generation: '2', problem: null }],
    ['deleted', { text: null, generation: null, problem: null }],
  ])('reads again when an object was %s during a read', async (change, expected) => {
    server.seed('site', 'publish.json', 'old');
    let tokenCount = 0;
    const reader = createGcsClient(origin, {
      getToken: async (): Promise<string> => {
        tokenCount += 1;
        if (tokenCount === 2) {
          await (change === 'replaced'
            ? Promise.resolve(server.seed('site', 'publish.json', 'new'))
            : client.delete('site', 'publish.json'));
        }
        return 'token';
      },
    });

    expect(await reader.read('site', 'publish.json')).toEqual(expected);
  });

  it('says so when an object was replaced during each of the reads it makes', async () => {
    let calls = 0;
    const reader = createGcsClient(origin, {
      getToken: (): Promise<string> => {
        // Another writer replaces the object before every call.
        calls += 1;
        server.seed('site', 'publish.json', `write ${String(calls)}`);
        return Promise.resolve('token');
      },
    });

    expect(await reader.read('site', 'publish.json')).toEqual({
      text: null,
      generation: null,
      problem: `the object was replaced during each of ${String(gcsReadAttempts)} reads`,
    });
    expect(calls).toBe(2 * gcsReadAttempts);
  });
});
