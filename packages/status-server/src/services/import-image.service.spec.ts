import type { LookupAddress } from 'node:dns';
import type { RequestListener } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo, LookupFunction } from 'node:net';
import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';

import { ImageKind } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeGuardedFetchService } from '../../../status-runners/src/services/node-guarded-fetch.service.js';
import {
  testOnlyHttpsCertificate,
  testOnlyHttpsPrivateKey,
} from '../../../status-runners/src/services/test-only-https.spec-support.js';
import { InMemoryPublishTarget } from '../../../status/src/test-support/in-memory-publish-target.spec-support.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { IGuardedRequest } from '../interfaces/i-guarded-request.js';
import type { IImageReading } from '../interfaces/i-image-slot.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import { ImageUploadService } from './image-upload.service.js';
import { ImportImageService } from './import-image.service.js';
import { TeamImageService } from './team-image.service.js';

const site = 'https://status.example.com';
const megabyte = 1024 * 1024;
const logoSlot = { kinds: [ImageKind.png, ImageKind.jpeg, ImageKind.webp] };

/** The IP addresses of the names, of which none is called: the connection of the specs goes to this machine. */
const names: ReadonlyMap<string, string> = new Map([
  ['status.example.com', '1.0.0.1'],
  ['moved.example.com', '10.0.0.7'],
]);

let server: Server;
let target: InMemoryPublishTarget;
/** What the server answers on each path. */
let pages: Map<string, RequestListener>;
/** What reached the server, as host and path. */
let requests: string[];
/** What the guarded fetch was asked for. */
let fetches: IGuardedRequest[];
let images: ImportImageService;

/** Opens the connection to the server of the test in place of the address that was checked. */
function connectToTestServer(options: ConnectionOptions): TLSSocket {
  const { port } = server.address() as AddressInfo;
  const lookup: LookupFunction = (name, lookupOptions, callback) => {
    options.lookup?.(name, lookupOptions, (error, addresses) => {
      const local = (addresses as LookupAddress[]).map(() => ({ address: '127.0.0.1', family: 4 }));
      callback(error, local);
    });
  };
  return connect({ ...options, port, lookup, ca: testOnlyHttpsCertificate });
}

/** The real fetch, with every request on record and a hundredth of the time, so that no test waits ten seconds. */
class QuickGuardedFetch implements IGuardedFetch {
  private readonly inner = new NodeGuardedFetchService(
    {
      readAddresses: (name): Promise<string[]> => Promise.resolve([names.get(name) ?? '10.0.0.8']),
    },
    '1.2.3',
    connectToTestServer,
  );

  fetch(request: IGuardedRequest): Promise<IGuardedAnswer> {
    fetches.push(request);
    const isSlow = request.address.endsWith('/slow.png');
    const timeoutMs = isSlow ? request.timeoutMs / 100 : request.timeoutMs;
    return this.inner.fetch({ ...request, timeoutMs });
  }
}

/** @returns a PNG of so many bytes, as far as anybody looks. */
function createPng(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.set(new TextEncoder().encode('IHDR'), 12);
  return bytes;
}

/** Has a path answer with a file. */
function answer(path: string, body: Uint8Array | string, type = 'image/png'): void {
  pages.set(path, (_request, response) => {
    response.writeHead(200, { 'Content-Type': type }).end(body);
  });
}

function fetchLogo(address: string): Promise<IImageReading> {
  return images.fetchImage(address, logoSlot, ImportSource.statuspage);
}

beforeEach(async () => {
  pages = new Map<string, RequestListener>();
  requests = [];
  fetches = [];
  target = new InMemoryPublishTarget();
  const tls = { cert: testOnlyHttpsCertificate, key: testOnlyHttpsPrivateKey };
  server = createServer(tls, (request, response) => {
    requests.push(`${request.headers.host ?? ''}${request.url ?? ''}`);
    const page = pages.get(request.url ?? '');
    if (typeof page === 'function') page(request, response);
    else response.writeHead(404).end(createPng(100));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const uploads = new ImageUploadService(new TeamImageService(target), (line): never => {
    throw new Error(line);
  });
  images = new ImportImageService(new QuickGuardedFetch(), uploads);
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe('ImportImageService (F50, task 1803)', () => {
  it('keeps an image under a name of our own, whatever the server calls it', async () => {
    answer('/logo', createPng(megabyte), 'text/html');

    const { error, key } = await fetchLogo(`${site}/logo`);

    expect(error).toBeUndefined();
    expect(key).toMatch(/^assets\/[\da-f]{32}\.png$/);
    expect(await target.readBytes(key ?? '')).toHaveLength(megabyte);
  });

  it('refuses an image that is not one', async () => {
    answer('/page.png', '<html><script>alert(1)</script></html>');
    answer('/drawing.png', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    answer('/icon.png', new Uint8Array([0, 0, 1, 0, 1, 0, ...new Array<number>(30).fill(0)]));

    const readings = [
      ...[await fetchLogo(`${site}/page.png`), await fetchLogo(`${site}/drawing.png`)],
      // An icon is an image, but none for a logo. The last one is an image that came with an error.
      ...[await fetchLogo(`${site}/icon.png`), await fetchLogo(`${site}/missing.png`)],
    ];

    expect(readings.map(({ key }) => key)).toEqual([null, null, null, null]);
    expect(new Set(readings.map(({ error }) => error)).size).toBe(4);
    expect(readings.every(({ error }) => (error ?? '') !== '')).toBe(true);
    expect(await target.list('')).toEqual([]);
  });

  it('fetches no image from a private address, nor after a redirect to one', async () => {
    answer('/logo.png', createPng(100));
    for (const [path, location] of [
      ['/moved.png', 'https://moved.example.com/logo.png'],
      ['/metadata.png', 'https://169.254.169.254/logo.png'],
      ['/plain.png', 'http://status.example.com/logo.png'],
    ] as const) {
      pages.set(path, (_request, response) => {
        response.writeHead(302, { Location: location }).end();
      });
    }

    for (const address of [
      ...['https://moved.example.com/logo.png', 'https://127.0.0.1/logo.png'],
      ...[`${site}/moved.png`, `${site}/metadata.png`, `${site}/plain.png`],
    ]) {
      const { error, key } = await fetchLogo(address);
      expect(key, address).toBeNull();
      expect(error, address).toBeDefined();
    }

    // Only the three redirects themselves were ever asked for.
    expect(requests).toEqual([
      ...['status.example.com/moved.png', 'status.example.com/metadata.png'],
      'status.example.com/plain.png',
    ]);
    expect((await fetchLogo(`${site}/logo.png`)).key).not.toBeNull();
  });

  it('gives up on an image over 1 MB or after 10 seconds', async () => {
    answer('/large.png', createPng(megabyte + 1));
    pages.set('/slow.png', (_request, response) => {
      response.writeHead(200).write(createPng(100));
    });

    const large = await fetchLogo(`${site}/large.png`);
    const slow = await fetchLogo(`${site}/slow.png`);

    expect(large).toEqual({ key: null, error: 'The answer is too large.' });
    expect(slow).toEqual({ key: null, error: 'The address did not answer in time.' });
    expect(fetches).toMatchObject([
      { maxBytes: megabyte, timeoutMs: 10_000 },
      { maxBytes: megabyte, timeoutMs: 10_000 },
    ]);
  });
});
