import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FakeClock } from '@stainlex/monitor/test-support';
import { FeedRecorder } from '@stainlex/status/test-support/recorded-feeds';
import type { IDoctorReport, IDoctorResult } from '@stainlex/status-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from './core.module.js';
import { CryptoRandom } from './services/crypto.random.js';

const now = new Date('2026-12-29T10:00:00.000Z');

/** The variables of each store begin so, and its bucket is named after the owner of its key. */
const stores = [
  ['STAINLEX_STATUS_S3', 'page-owner'],
  ['STAINLEX_STATUS_BACKUP_S3', 'backup-owner'],
  ['STAINLEX_MONITOR_S3', 'monitor-owner'],
] as const;

let folder: string;
let server: Server;
/** The objects by their path, `/bucket/key`. */
let objects: Map<string, string>;
/** The buckets that anybody may read. */
let openBuckets: Set<string>;
/** The buckets that never answer. */
let hangingBuckets: Set<string>;
let signedCalls: string[];

function toTag(body: string): string {
  return `"${createHash('md5').update(body).digest('hex')}"`;
}

/** Whether a write may happen, by its conditions. */
function isAllowed({ headers }: IncomingMessage, current: string | undefined): boolean {
  if (headers['if-none-match'] === '*') return current === undefined;
  const wanted = headers['if-match'];
  return wanted === undefined || (current !== undefined && toTag(current) === wanted);
}

/** Answers as S3 does, for a key that belongs to the bucket. */
function answerStore(request: IncomingMessage, response: ServerResponse, body: string): void {
  const { pathname, searchParams } = new URL(request.url ?? '', 'http://store.invalid');
  const current = objects.get(pathname);
  if (request.method === 'PUT') {
    if (!isAllowed(request, current)) {
      response.writeHead(412).end('<Error><Code>PreconditionFailed</Code></Error>');
      return;
    }
    objects.set(pathname, body);
    response.writeHead(200, { ETag: toTag(body) }).end();
  } else if (request.method === 'DELETE') {
    objects.delete(pathname);
    response.writeHead(204).end();
  } else if (searchParams.has('list-type')) {
    const bucket = `/${pathname.split('/')[1] ?? ''}/`;
    const start = `${bucket}${searchParams.get('prefix') ?? ''}`;
    const entries = [...objects].filter(([path]) => path.startsWith(start));
    const items = entries.map(
      ([path, text]) =>
        `<Contents><Key>${path.slice(bucket.length)}</Key><ETag>${toTag(text)}</ETag><LastModified>${now.toISOString()}</LastModified><Size>${String(text.length)}</Size></Contents>`,
    );
    response
      .writeHead(200, { 'Content-Type': 'application/xml' })
      .end(
        `<ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`,
      );
  } else if (current === undefined) {
    response.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
  } else {
    response.writeHead(200, { ETag: toTag(current) }).end(current);
  }
}

/** Lets each owner into their own bucket, and strangers only where it is open. */
function handle(request: IncomingMessage, response: ServerResponse): void {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    const bucket = (request.url ?? '').split('/')[1]?.split('?')[0] ?? '';
    const owner = /Credential=([^/]+)/u.exec(request.headers.authorization ?? '')?.[1];
    if (owner !== undefined) signedCalls.push(`${owner} ${bucket}`);
    if (hangingBuckets.has(bucket)) return;
    const isReadByAnyone = request.method === 'GET' && openBuckets.has(bucket);
    if (owner !== bucket && !isReadByAnyone) {
      response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
      return;
    }
    answerStore(request, response, Buffer.concat(chunks).toString('utf8'));
  });
}

/** Runs the doctor on a page whose stores are the three buckets. */
async function examine(): Promise<IDoctorReport> {
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return (
    await createStainlexCore({
      clock: new FakeClock(now),
      random: new CryptoRandom(),
    }).loadStatus()
  ).doctor({
    config: {
      ...{ publicUrl: `${origin}/page-owner`, adminUrl: `${origin}/admin`, trustedProxies: 1 },
      ...{ publishTo: 's3://page-owner', backupTo: 's3://backup-owner/status' },
      monitorHistory: ['s3://monitor-owner'],
    },
    ...{ offParts: [], configDiagnostics: [], configDirectory: folder },
    databasePath: join(folder, 'status.sqlite'),
    adminPort: (server.address() as AddressInfo).port,
  });
}

/** @returns the result of the check whose name begins so. */
function find({ checks }: IDoctorReport, start: string): IDoctorResult | undefined {
  return checks.find(({ name }) => name.startsWith(start));
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-doctor-'));
  objects = new Map();
  openBuckets = new Set(['page-owner']);
  hangingBuckets = new Set();
  signedCalls = [];
  server = createServer(handle);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const [feed] = new FeedRecorder().runEach(now.getTime(), 'p');
  objects.set('/monitor-owner/history/feed/default.json', `${JSON.stringify(feed)}\n`);
  vi.stubEnv('AWS_REGION', 'eu-west-2');
  for (const [prefix, owner] of stores) {
    vi.stubEnv(
      `${prefix}_ENDPOINT`,
      `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    );
    vi.stubEnv(`${prefix}_ACCESS_KEY_ID`, owner);
    vi.stubEnv(`${prefix}_SECRET_ACCESS_KEY`, `sentinel-of-${owner}`);
  }
});

afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('status doctor over its stores (F50, task 1774)', () => {
  it('tests each store with its own variables', async () => {
    const before = new Map(objects);
    const report = await examine();

    expect(find(report, 'The public store')?.findings).toEqual([]);
    expect(find(report, 'The store of the backups')?.findings).toEqual([]);
    expect(find(report, "The monitor's news in")?.findings).toEqual([]);
    expect(find(report, "The monitor's news without a key")?.findings).toEqual([]);
    expect(new Set(signedCalls)).toEqual(new Set(stores.map(([, owner]) => `${owner} ${owner}`)));
    expect(objects).toEqual(before);

    vi.stubEnv('STAINLEX_STATUS_BACKUP_S3_ACCESS_KEY_ID', 'somebody-else');
    const wrong = await examine();
    expect(find(wrong, 'The public store')?.findings).toEqual([]);
    expect(find(wrong, 'The store of the backups')?.findings).toMatchObject([
      { code: 'Status/BackupMissing' },
    ]);
    expect(JSON.stringify(wrong)).toContain('AccessDenied, HTTP 403');
    expect(JSON.stringify(wrong)).not.toMatch(/sentinel|somebody-else/);
  });

  it('finds the news in a bucket that anybody may read', async () => {
    openBuckets.add('monitor-owner');
    const report = await examine();

    expect(find(report, "The monitor's news without a key")?.findings).toMatchObject([
      { code: 'Status/HostsNotSeparate' },
    ]);
  });

  it('says which half of a key is missing', async () => {
    vi.stubEnv('STAINLEX_STATUS_S3_SECRET_ACCESS_KEY', '');

    expect(find(await examine(), 'The public store')?.findings).toMatchObject([
      { code: 'Status/SecretMissing', severity: 'error' },
    ]);
  });

  it('gives up on a store that never answers, and does the other checks', async () => {
    hangingBuckets.add('backup-owner');
    const report = await examine();

    expect(find(report, 'The store of the backups')?.findings).toMatchObject([
      { code: 'Status/BackupMissing' },
    ]);
    // The calls end by themselves, or the command would not.
    expect(find(report, 'The store of the backups')?.findings[0]?.problem).toContain('write');
    expect(find(report, 'The public store')?.findings).toEqual([]);
  }, 30_000);
});
