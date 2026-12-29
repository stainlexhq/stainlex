import { resolvePublishHeaders } from '@stainlex/status';
import { describePublishTargetContract } from '@stainlex/status/test-support/publish-target-contract';
import { InMemoryS3ObjectClient } from '@stainlex/monitor-runners/test-support';
import { beforeEach, describe, expect, it } from 'vitest';

import { PublishKeyInvalidException } from '../exceptions/publish-key-invalid.exception.js';
import { PublishStoreFailedException } from '../exceptions/publish-store-failed.exception.js';
import { refusedPublishKeys } from './refused-publish-keys.spec-support.js';
import { S3PublishTarget } from './s3.publish-target.js';

const options = { contentType: 'application/json', cacheControl: 'no-store' };
const body = new TextEncoder().encode('text');

describe.each(['', 'status/page'])('with the prefix "%s"', (prefix) => {
  describePublishTargetContract('S3', () => {
    const client = new InMemoryS3ObjectClient();
    return Promise.resolve({
      openWriter: (): S3PublishTarget => new S3PublishTarget(client, { bucket: 'acme', prefix }),
      close: (): Promise<void> => Promise.resolve(),
    });
  });
});

describe('S3PublishTarget (F50, task 1732)', () => {
  let client: InMemoryS3ObjectClient;
  let target: S3PublishTarget;

  beforeEach(() => {
    client = new InMemoryS3ObjectClient();
    target = new S3PublishTarget(client, { bucket: 'acme', prefix: 'status' });
  });

  it('stores incidents without an ending as text/html', async () => {
    const key = 'incidents/k3j9x2m1q8zp';
    await target.write(key, body, resolvePublishHeaders(key));

    expect(client.uploads.get(`acme/status/${key}`)).toEqual({
      bytes: body,
      contentType: 'text/html; charset=utf-8',
      cacheControl: 'public, max-age=30, stale-if-error=86400',
    });
  });

  it('names the refusal and never the key', async () => {
    client.failure = Object.assign(new Error('The key AKIASPEC with secret spec-secret is wrong'), {
      name: 'InvalidAccessKeyId',
      AWSAccessKeyId: 'AKIASPEC',
      $metadata: { httpStatusCode: 403 },
    });

    const failures = await Promise.all(
      [
        target.read('live.json'),
        target.write('live.json', body, options),
        target.list(''),
        target.delete('live.json'),
      ].map((call) => call.then(() => null).catch((error: unknown) => error)),
    );

    for (const failure of failures) {
      expect(failure).toBeInstanceOf(PublishStoreFailedException);
      expect(String(failure)).toContain('s3://acme/status');
      expect(String(failure)).toContain('InvalidAccessKeyId, HTTP 403');
      expect(JSON.stringify(failure, Object.getOwnPropertyNames(failure))).not.toMatch(
        /AKIASPEC|spec-secret/,
      );
      expect((failure as Error).cause).toBeUndefined();
    }
  });

  it('gives the reason when no answer came', async () => {
    client.failure = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), {
      $metadata: { attempts: 3 },
    });
    await expect(target.read('live.json')).rejects.toThrow('connect ECONNREFUSED 127.0.0.1:9');

    client.failure = Object.assign(new Error(''), { name: 'AggregateError' });
    await expect(target.read('live.json')).rejects.toThrow('AggregateError');
  });

  it.each(refusedPublishKeys)('refuses the key %j, as a folder does', async (key) => {
    await expect(target.read(key)).rejects.toThrow(PublishKeyInvalidException);
    await expect(target.write(key, body, options)).rejects.toThrow(PublishKeyInvalidException);
    await expect(target.delete(key)).rejects.toThrow(PublishKeyInvalidException);
    expect(client.objects.size).toBe(0);
  });

  it('lists only what a key can name, and nothing beside its prefix', async () => {
    await target.write('live.json', body, options);
    for (const key of ['status', 'status/', 'status/a.b/c', 'status2/live.json', 'other.json']) {
      await client.putObject('acme', key, 'text', 'text/plain');
    }

    expect((await target.list('')).map(({ key }) => key)).toEqual(['live.json']);
  });

  it('never writes under an empty entity tag, which S3 would take as no condition', async () => {
    await target.write('live.json', body, options);
    client.etags.set('acme/status/live.json', '');

    await expect(target.read('live.json')).rejects.toThrow('without an entity tag');
    expect(await target.write('live.json', body, { ...options, ifMatch: '' })).toBeNull();
  });
});
