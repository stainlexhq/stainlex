import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { s3StoreVariables } from '../constants/s3-store-variables.constant.js';
import { LazyAwsSdkS3ObjectClient } from './lazy.aws-sdk.s3-object-client.js';

/** What the loopback store saw of a request. */
interface IReceivedRequest {
  readonly method: string | undefined;
  readonly host: string | undefined;
  readonly path: string | undefined;
}

/** A running loopback store. */
interface ILoopbackStore {
  readonly url: string;
  readonly received: IReceivedRequest[];
  /** The access key id each request was signed with. */
  readonly signingKeyIds: Array<string | undefined>;
}

let server: Server | null = null;

/** Starts a loopback store that records each request and answers 200, returning its URL and the record. */
async function startLoopbackStore(): Promise<ILoopbackStore> {
  const signingKeyIds: Array<string | undefined> = [];
  const received: IReceivedRequest[] = [];
  server = createServer((request: IncomingMessage, response) => {
    received.push({ method: request.method, host: request.headers.host, path: request.url });
    signingKeyIds.push(/Credential=([^/]+)/u.exec(request.headers.authorization ?? '')?.[1]);
    request.resume();
    response.writeHead(200, { ETag: '"e"' }).end();
  });
  const listening = server;
  await new Promise<void>((done) => listening.listen(0, '127.0.0.1', done));
  const address = listening.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { url: `http://127.0.0.1:${port}`, received, signingKeyIds };
}

describe('LazyAwsSdkS3ObjectClient endpoint (F48 M17, task 1250)', () => {
  afterEach(async (): Promise<void> => {
    vi.unstubAllEnvs();
    await new Promise<void>((done) => (server === null ? done() : server.close(() => done())));
    server = null;
  });

  it('sends S3 requests to the configured endpoint', async () => {
    const store = await startLoopbackStore();
    const client = new LazyAwsSdkS3ObjectClient({
      read: (): Record<string, string> => ({
        STAINLEX_MONITOR_S3_ENDPOINT: store.url,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'spec-key',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'spec-secret',
      }),
    });
    vi.stubEnv('AWS_REGION', 'auto');

    await client.putObject('shared-history', 'history/runs/a.json', '{}', 'application/json');

    expect(store.received).toEqual([
      {
        method: 'PUT',
        host: store.url.replace('http://', ''),
        path: '/shared-history/history/runs/a.json?x-id=PutObject',
      },
    ]);
  });

  it('sends a publishing write and a listing to the configured endpoint', async () => {
    const store = await startLoopbackStore();
    const client = new LazyAwsSdkS3ObjectClient({
      read: (): Record<string, string> => ({
        STAINLEX_MONITOR_S3_ENDPOINT: store.url,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'spec-key',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'spec-secret',
      }),
    });
    vi.stubEnv('AWS_REGION', 'auto');

    const etag = await client.writeObject('site', 'index.html', new Uint8Array([0xff]), {
      contentType: 'text/html',
    });

    expect(etag).toBe('"e"');
    expect(await client.listObjects('site', '')).toEqual([]);
    expect(store.received.map((request) => request.method)).toEqual(['PUT', 'GET']);
  });

  it('refuses a half-set key pair, naming the missing variable, and sends nothing', async () => {
    const store = await startLoopbackStore();
    const client = new LazyAwsSdkS3ObjectClient({
      read: (): Record<string, string> => ({
        STAINLEX_MONITOR_S3_ENDPOINT: store.url,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'spec-key-value',
      }),
    });
    vi.stubEnv('AWS_REGION', 'auto');

    const refusal = client.putObject('shared-history', 'k', '{}', 'application/json');

    await expect(refusal).rejects.toThrow('STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY is not set');
    await expect(refusal).rejects.not.toThrow('spec-key-value');
    await expect(client.listKeys('shared-history', '')).rejects.toThrow('is not set');
    expect(store.received).toEqual([]);
  });

  it('opens each store with its own variables', async () => {
    const store = await startLoopbackStore();
    const environment = {
      read: (): Record<string, string> => ({
        STAINLEX_STATUS_S3_ENDPOINT: store.url,
        STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'page-key',
        STAINLEX_STATUS_S3_SECRET_ACCESS_KEY: 'page-secret',
        STAINLEX_STATUS_BACKUP_S3_ENDPOINT: store.url,
        STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID: 'backup-key',
        STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY: 'backup-secret',
        STAINLEX_MONITOR_S3_ENDPOINT: store.url,
        STAINLEX_MONITOR_S3_ACCESS_KEY_ID: 'monitor-key',
        STAINLEX_MONITOR_S3_SECRET_ACCESS_KEY: 'monitor-secret',
      }),
    };
    vi.stubEnv('AWS_REGION', 'auto');

    for (const role of ['page', 'backup', 'monitorHistory'] as const) {
      await new LazyAwsSdkS3ObjectClient(environment, s3StoreVariables[role]).listKeys('b', '');
    }
    await new LazyAwsSdkS3ObjectClient(environment).listKeys('b', '');

    expect(store.signingKeyIds).toEqual(['page-key', 'backup-key', 'monitor-key', 'monitor-key']);
  });

  it('uses the standard AWS credentials when a store has none of its own', async () => {
    const store = await startLoopbackStore();
    vi.stubEnv('AWS_PROFILE', undefined);
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'standard-key');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'standard-secret');
    const client = new LazyAwsSdkS3ObjectClient(
      { read: (): Record<string, string> => ({ STAINLEX_STATUS_S3_ENDPOINT: store.url }) },
      s3StoreVariables.page,
    );

    await client.listKeys('site', '');

    expect(store.signingKeyIds).toEqual(['standard-key']);
  });

  it('gives a slow write longer than a store that does not answer (F50, task 1741)', async () => {
    const answerAfterMs = 1_000;
    const slowServer = createServer((request, response) => {
      if (request.method === 'PUT') {
        request.resume();
        setTimeout(() => response.writeHead(200, { etag: '"a"' }).end(), answerAfterMs);
      }
    });
    server = slowServer;
    await new Promise<void>((resolve) => {
      slowServer.listen(0, '127.0.0.1', resolve);
    });
    const { port } = slowServer.address() as AddressInfo;
    const client = new LazyAwsSdkS3ObjectClient(
      {
        read: (): Record<string, string> => ({
          STAINLEX_STATUS_S3_ENDPOINT: `http://127.0.0.1:${String(port)}`,
          STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'page-key',
          STAINLEX_STATUS_S3_SECRET_ACCESS_KEY: 'page-secret',
        }),
      },
      s3StoreVariables.page,
      { requestTimeoutMs: 200, maxAttempts: 1 },
    );

    const body = new Uint8Array(20_000);
    await expect(client.writeObject('b', 'k', body, { contentType: 'text/plain' })).resolves.toBe(
      '"a"',
    );
    await expect(client.readObject('b', 'k')).rejects.toThrow('200 ms');
    slowServer.closeAllConnections();
  });
});
