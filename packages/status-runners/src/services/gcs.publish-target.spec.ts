import { createGcsClient, FakeGcsServer } from '@stainlex/monitor-runners/test-support';
import { resolvePublishHeaders } from '@stainlex/status';
import { describePublishTargetContract } from '@stainlex/status/test-support/publish-target-contract';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PublishKeyInvalidException } from '../exceptions/publish-key-invalid.exception.js';
import { PublishStoreFailedException } from '../exceptions/publish-store-failed.exception.js';
import { GcsPublishTarget } from './gcs.publish-target.js';
import { refusedPublishKeys } from './refused-publish-keys.spec-support.js';

const options = { contentType: 'application/json', cacheControl: 'no-store' };
const body = new TextEncoder().encode('text');

describe.each(['', 'status/page'])('with the prefix "%s"', (prefix) => {
  describePublishTargetContract('Cloud Storage', async () => {
    const server = new FakeGcsServer();
    const origin = await server.start();
    return {
      openWriter: (): GcsPublishTarget =>
        new GcsPublishTarget(createGcsClient(origin), { bucket: 'acme', prefix }),
      close: (): Promise<void> => server.stop(),
    };
  });
});

describe('GcsPublishTarget (F50, task 1732)', () => {
  let server: FakeGcsServer;
  let origin: string;
  let target: GcsPublishTarget;

  beforeEach(async () => {
    server = new FakeGcsServer();
    origin = await server.start();
    target = new GcsPublishTarget(createGcsClient(origin), { bucket: 'acme', prefix: 'status' });
  });

  afterEach(async () => {
    await server.stop();
  });

  it('stores incidents without an ending as text/html', async () => {
    const key = 'incidents/k3j9x2m1q8zp';
    await target.write(key, body, resolvePublishHeaders(key));

    expect(server.objectOf('acme', `status/${key}`)).toMatchObject({
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'public, max-age=30, stale-if-error=86400',
    });
  });

  it('names the refusal and never the key', async () => {
    server.failNextWriteWith = 403;
    const refusal = target.write('live.json', body, options);
    await expect(refusal).rejects.toThrow(PublishStoreFailedException);
    await expect(refusal).rejects.toThrow(/gs:\/\/acme\/status.*answered 403/);
    await expect(refusal).rejects.not.toThrow('fixed-token');

    server.failNextReadWith = 401;
    await expect(target.read('live.json')).rejects.toThrow(/live\.json.*answered 401/);
  });

  it('reports a list and a delete that got no answer', async () => {
    await server.stop();

    await expect(target.list('')).rejects.toThrow(PublishStoreFailedException);
    await expect(target.delete('live.json')).rejects.toThrow(PublishStoreFailedException);
    server = new FakeGcsServer();
    await server.start();
  });

  it.each(refusedPublishKeys)('refuses the key %j, as a folder does', async (key) => {
    await expect(target.read(key)).rejects.toThrow(PublishKeyInvalidException);
    await expect(target.write(key, body, options)).rejects.toThrow(PublishKeyInvalidException);
    await expect(target.delete(key)).rejects.toThrow(PublishKeyInvalidException);
    expect(server.requests).toEqual([]);
  });

  it('reads again when the file changes between the two halves of a read', async () => {
    server.seed('acme', 'publish.json', 'old');
    let tokenCount = 0;
    const tokenProvider = {
      getToken: (): Promise<string> => {
        tokenCount += 1;
        if (tokenCount === 2) {
          server.seed('acme', 'publish.json', 'new');
        }
        return Promise.resolve('fixed-token');
      },
    };
    const reader = new GcsPublishTarget(createGcsClient(origin, tokenProvider), {
      bucket: 'acme',
      prefix: '',
    });

    expect(await reader.read('publish.json')).toEqual({ text: 'new', entityTag: '2' });
    expect(tokenCount).toBe(4);
  });

  it('writes nothing under an empty entity tag', async () => {
    expect(await target.write('live.json', body, { ...options, ifMatch: '' })).toBeNull();
    expect(server.requests).toEqual([]);
  });
});
