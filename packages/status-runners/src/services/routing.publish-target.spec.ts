import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createGcsClient,
  FakeGcsServer,
  InMemoryS3ObjectClient,
} from '@stainlex/monitor-runners/test-support';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { StoreAddressInvalidException } from '../exceptions/store-address-invalid.exception.js';
import type { IPublishTargetSources } from '../interfaces/i-publish-target-sources.js';
import { RoutingPublishTarget } from './routing.publish-target.js';

const options = { contentType: 'application/json', cacheControl: 'no-store' };

describe('RoutingPublishTarget (F50, task 1732)', () => {
  let directory: string;
  let server: FakeGcsServer;
  let s3Client: InMemoryS3ObjectClient;
  let sources: IPublishTargetSources;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'publish-routing-'));
    server = new FakeGcsServer();
    s3Client = new InMemoryS3ObjectClient();
    const gcsClient = createGcsClient(await server.start());
    sources = { s3Client, gcsClient, startDirectory: directory };
  });

  afterEach(async () => {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  });

  it('publishes to the store the address names', async () => {
    for (const address of ['s3://acme', 's3://acme/status/', 'gs://acme/status', './page']) {
      const target = new RoutingPublishTarget(address, sources);
      const entityTag = await target.write('live.json', new TextEncoder().encode(address), options);

      expect(await target.read('live.json')).toEqual({ text: address, entityTag });
      expect(await target.list('')).toMatchObject([{ key: 'live.json', entityTag }]);
    }

    expect(s3Client.objects.get('acme/live.json')).toBe('s3://acme');
    expect(s3Client.objects.get('acme/status/live.json')).toBe('s3://acme/status/');
    expect(server.textOf('acme', 'status/live.json')).toBe('gs://acme/status');
    expect(await readFile(join(directory, 'page', 'live.json'), 'utf8')).toBe('./page');

    const target = new RoutingPublishTarget('s3://acme', sources);
    await target.delete('live.json');
    expect(s3Client.objects.has('acme/live.json')).toBe(false);
  });

  it.each([
    '',
    ' ',
    's3://',
    's3:///status',
    'gs://',
    'S3://acme',
    'r2://acme',
    'https://acme.example.com',
    's3://spec-key:spec-secret@acme/status',
  ])('refuses the address %j without quoting it', (address) => {
    expect(() => new RoutingPublishTarget(address, sources)).toThrow(StoreAddressInvalidException);
    expect(() => new RoutingPublishTarget(address, sources)).not.toThrow('spec-secret');
  });
});
