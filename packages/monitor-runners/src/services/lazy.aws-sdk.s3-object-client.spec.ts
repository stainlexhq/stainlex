import { createServer, type IncomingMessage, type Server } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { LazyAwsSdkS3ObjectClient } from './lazy.aws-sdk.s3-object-client.js';

/** What the loopback store saw of a request. */
interface IReceivedRequest {
  readonly method: string | undefined;
  readonly host: string | undefined;
  readonly path: string | undefined;
}

let server: Server | null = null;

/** Starts a loopback store that records each request and answers 200, returning its URL and the record. */
async function startLoopbackStore(): Promise<{ url: string; received: IReceivedRequest[] }> {
  const received: IReceivedRequest[] = [];
  server = createServer((request: IncomingMessage, response) => {
    received.push({ method: request.method, host: request.headers.host, path: request.url });
    request.resume();
    response.writeHead(200, { ETag: '"e"' }).end();
  });
  const listening = server;
  await new Promise<void>((done) => listening.listen(0, '127.0.0.1', done));
  const address = listening.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return { url: `http://127.0.0.1:${port}`, received };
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
});
