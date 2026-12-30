import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { S3PublishTarget } from './s3.publish-target.js';
import { StoreCredentialsService } from './store-credentials.service.js';

const pageKeyId = 'STAINLEX_STATUS_S3_ACCESS_KEY_ID';
const pageSecret = 'STAINLEX_STATUS_S3_SECRET_ACCESS_KEY';

/** @returns the service over these variables. */
function createService(variables: Record<string, string>): StoreCredentialsService {
  return new StoreCredentialsService({ read: () => variables });
}

describe('StoreCredentialsService (F50, task 1732)', () => {
  /** The access key id and region each request was signed with. */
  let signatures: string[];
  let server: Server;
  let endpoint: string;

  beforeEach(async () => {
    signatures = [];
    server = createServer((request, response) => {
      const credential = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/\d+\/([^/]+)/u.exec(
        request.headers.authorization ?? '',
      );
      signatures.push(`${credential?.[1] ?? ''} ${credential?.[2] ?? ''}`);
      request.resume();
      response.writeHead(200).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  });

  it('opens each store with its own variables', async () => {
    vi.stubEnv('AWS_REGION', 'eu-west-2');
    const service = createService({
      AWS_REGION: 'eu-west-2',
      STAINLEX_STATUS_S3_ENDPOINT: endpoint,
      [pageKeyId]: 'page-key',
      [pageSecret]: 'page-secret',
      STAINLEX_STATUS_BACKUP_S3_ENDPOINT: endpoint,
      STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID: 'backup-key',
      STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY: 'backup-secret',
      STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
      STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
      STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'monitor-secret',
    });

    for (const role of ['page', 'backup', 'monitorHistory'] as const) {
      expect(service.checkCredentials(role, 's3://acme')).toBeNull();
      await service.createS3Client(role).listKeys('acme', '');
    }

    expect(signatures).toEqual([
      'page-key eu-west-2',
      'backup-key eu-west-2',
      'monitor-key eu-west-2',
    ]);
  });

  it('uses the standard AWS credentials when a store has none of its own', async () => {
    vi.stubEnv('AWS_PROFILE', undefined);
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'standard-key');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'standard-secret');
    const service = createService({ STAINLEX_STATUS_S3_ENDPOINT: endpoint });

    expect(service.checkCredentials('page', 's3://acme')).toBeNull();
    await service.createS3Client('page').listKeys('acme', '');

    expect(signatures).toEqual(['standard-key auto']);
  });

  it('opens a history without any region set, as on a laptop', async () => {
    vi.stubEnv('AWS_REGION', undefined);
    vi.stubEnv('AWS_PROFILE', undefined);
    vi.stubEnv('AWS_CONFIG_FILE', 'no-such-file');
    const service = createService({
      STAINLEX_MONITOR_S3_ENDPOINT: endpoint,
      STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
      STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'monitor-secret',
    });

    await service.createS3Client('monitorHistory').listKeys('acme', '');

    expect(signatures).toEqual(['monitor-key auto']);
  });

  it.each([
    [pageKeyId, pageSecret],
    [pageSecret, pageKeyId],
  ])('refuses half a key pair by the name of the missing variable', async (given, missing) => {
    const service = createService({
      STAINLEX_STATUS_S3_ENDPOINT: endpoint,
      [given]: 'given-value',
      [missing]: '',
    });

    const diagnostic = service.checkCredentials('page', 's3://acme');
    expect(diagnostic).toMatchObject({
      code: 'Status/SecretMissing',
      severity: DiagnosticSeverity.error,
    });
    expect(diagnostic?.message).toMatch(new RegExp(`^${missing} is not set`));
    expect(diagnostic?.message).not.toContain('given-value');

    const target = new S3PublishTarget(service.createS3Client('page'), {
      bucket: 'acme',
      prefix: '',
    });
    await expect(target.read('live.json')).rejects.toThrow(`${missing} is not set`);
    expect(signatures).toEqual([]);
  });

  it('counts half a key pair without an endpoint, but the monitor not', () => {
    const service = createService({
      [pageKeyId]: 'page-key',
      STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
    });

    expect(service.checkCredentials('page', 's3://acme')?.code).toBe('Status/SecretMissing');
    expect(service.checkCredentials('monitorHistory', 's3://acme')).toBeNull();
  });

  it('says that Cloud Storage opens only on a Google machine', () => {
    const diagnostic = createService({ [pageKeyId]: 'page-key' }).checkCredentials(
      'page',
      'gs://acme/status',
    );

    expect(diagnostic).toMatchObject({
      code: 'Status/StoreOnlyFromGoogle',
      severity: DiagnosticSeverity.warning,
    });
    expect(diagnostic?.message).toContain('gs://acme/status');
    expect(diagnostic?.message).toContain('--without-admin');
  });

  it('asks a folder for no key', () => {
    const service = createService({ [pageKeyId]: 'page-key' });
    expect(service.checkCredentials('page', './page')).toBeNull();
  });
});
