import type { LookupAddress } from 'node:dns';
import type { IncomingHttpHeaders, RequestListener, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo, LookupFunction } from 'node:net';
import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import { gzipSync } from 'node:zlib';

import { GuardedFetchProblem, type IGuardedRequest } from '@stainlex/status-server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NodeGuardedFetchService } from './node-guarded-fetch.service.js';
import {
  testOnlyHttpsCertificate,
  testOnlyHttpsPrivateKey,
} from './test-only-https.spec-support.js';

const site = 'https://status.example.com';
const movedSite = 'https://moved.example.com';

/** Public addresses, of which none is ever called: the connection of the specs goes to this machine. */
const publicAddress = '1.0.0.1';
const otherPublicAddress = '2606:2800::1';
const privateAddress = '10.0.0.7';

/** Packed bytes that unpack to nothing, however many there are. */
const emptyMembers = Buffer.concat(Array.from({ length: 500 }, () => gzipSync('')));

let server: Server;
/** What the server answers on each path; 404 elsewhere. */
let pages: Map<string, RequestListener>;
/** What the DNS answers for each name, one answer after the other; the last one stays. */
let names: Map<string, string[][]>;
/** What reached the server, as host and path, and the headers of each. */
let requests: string[];
let sentHeaders: IncomingHttpHeaders[];
/** The addresses each connection was to go to. */
let dialled: string[][];
let guardedFetch: NodeGuardedFetchService;

/**
 * Opens a connection with all that was asked of it, but to the server of the test: when Node looks the name up, the
 * addresses it is given are noted, and each is replaced by the one of this machine.
 */
function connectToTestServer(options: ConnectionOptions): TLSSocket {
  expect(options.port).toBe(443);
  const { port } = server.address() as AddressInfo;
  const lookup: LookupFunction = (name, lookupOptions, callback) => {
    options.lookup?.(name, lookupOptions, (error, addresses) => {
      const checked = addresses as LookupAddress[];
      dialled.push(checked.map(({ address }) => address));
      callback(
        error,
        checked.map(() => ({ address: '127.0.0.1', family: 4 })),
      );
    });
  };
  return connect({ ...options, port, lookup, ca: testOnlyHttpsCertificate });
}

/**
 * Opens a connection that fails in the moment its addresses are known, as on a machine without a way to them: no machine
 * has the address of its own that is asked for, which every system says at once.
 */
function failAtOnce(options: ConnectionOptions): TLSSocket {
  const lookup: LookupFunction = (name, lookupOptions, callback) => {
    options.lookup?.(name, lookupOptions, (error) => callback(error, '127.0.0.1', 4));
  };
  const local = { localAddress: '192.0.2.1' };
  return connect({ ...options, ...local, lookup });
}

/** Has a path lead on to another address. */
function redirect(path: string, location: string, status = 302): void {
  pages.set(path, (_request, response) => {
    response.writeHead(status, { Location: location }).end('moved');
  });
}

/** Has a path answer with a text. */
function answer(path: string, body: string | Buffer, headers: Record<string, string> = {}): void {
  pages.set(path, (_request, response) => {
    response.writeHead(200, headers).end(body);
  });
}

/** Reads an address with limits that no test meets by accident. */
function read(address: string, limits: Partial<IGuardedRequest> = {}): Promise<string> {
  return guardedFetch
    .fetch({ address, maxBytes: 1_000, timeoutMs: 20_000, ...limits })
    .then(({ body }) => Buffer.from(body).toString());
}

beforeEach(async () => {
  pages = new Map();
  names = new Map([
    ['status.example.com', [[publicAddress, otherPublicAddress]]],
    ['moved.example.com', [[otherPublicAddress]]],
  ]);
  requests = [];
  sentHeaders = [];
  dialled = [];
  const tls = { cert: testOnlyHttpsCertificate, key: testOnlyHttpsPrivateKey };
  server = createServer(tls, (request, response) => {
    requests.push(`${request.headers.host ?? ''}${request.url ?? ''}`);
    sentHeaders.push(request.headers);
    const page = pages.get(request.url ?? '');
    if (typeof page === 'function') {
      page(request, response);
    } else {
      response.writeHead(404).end('nothing here');
    }
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const dns = {
    readAddresses: (name: string): Promise<string[]> => {
      const answers = names.get(name) ?? [[]];
      return Promise.resolve((answers.length > 1 ? answers.shift() : answers[0]) ?? []);
    },
  };
  guardedFetch = new NodeGuardedFetchService(dns, '1.2.3', connectToTestServer);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

describe('NodeGuardedFetchService (F50, task 1852)', () => {
  it('gives the answer, its status and what the next request needs', async () => {
    answer('/a', gzipSync('hello'), {
      'Content-Encoding': 'gzip',
      ETag: '"one"',
      'Retry-After': '120',
    });

    const found = await guardedFetch.fetch({
      address: `${site}/a#part`,
      maxBytes: 100,
      timeoutMs: 20_000,
    });

    expect({ ...found, body: Buffer.from(found.body).toString() }).toEqual({
      address: `${site}/a`,
      status: 200,
      entityTag: '"one"',
      retryAfter: '120',
      body: 'hello',
    });
    expect(dialled).toEqual([[publicAddress, otherPublicAddress]]);
  });

  it('gives an answer without news as one with an empty body', async () => {
    pages.set('/a', (_request, response) => {
      response.writeHead(304, { 'Content-Encoding': 'gzip' }).end();
    });

    const found = await guardedFetch.fetch({
      address: `${site}/a`,
      maxBytes: 5,
      timeoutMs: 20_000,
      entityTag: '"one"',
    });

    expect(found).toMatchObject({ status: 304, entityTag: null, retryAfter: null });
    expect(found.body).toHaveLength(0);
    expect(sentHeaders[0]).toMatchObject({ 'if-none-match': '"one"' });
  });

  it.each([privateAddress, '127.0.0.1', '169.254.169.254', '::1', '::ffff:10.0.0.7'])(
    'refuses a name with one private address among public ones',
    async (inside) => {
      names.set('status.example.com', [[publicAddress, inside, otherPublicAddress]]);

      await expect(read(site)).rejects.toMatchObject({
        problem: GuardedFetchProblem.addressNotPublic,
      });
      expect(dialled).toEqual([]);
    },
  );

  it('refuses a name that has no address', async () => {
    names.set('status.example.com', [[]]);

    await expect(read(site)).rejects.toMatchObject({ problem: GuardedFetchProblem.nameUnknown });
  });

  it('connects to the address it checked when the DNS answers differently the second time', async () => {
    names.set('status.example.com', [[publicAddress], [privateAddress]]);
    answer('/', 'hello');

    await expect(read(site)).resolves.toBe('hello');

    expect(dialled).toEqual([[publicAddress]]);
    // The second request asks again, and is refused for what the DNS says now.
    await expect(read(site)).rejects.toMatchObject({
      problem: GuardedFetchProblem.addressNotPublic,
    });
    expect(dialled).toHaveLength(1);
  });

  it('checks the certificate against the name', async () => {
    names.set('other.example.com', [[publicAddress]]);

    await expect(read('https://other.example.com')).rejects.toMatchObject({
      problem: GuardedFetchProblem.noAnswer,
    });
    expect(requests).toEqual([]);
  });

  it('checks the certificate also where the environment switches that off', async () => {
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    names.set('other.example.com', [[publicAddress]]);

    await expect(read('https://other.example.com')).rejects.toMatchObject({
      problem: GuardedFetchProblem.noAnswer,
    });
    expect(requests).toEqual([]);
  });

  it('survives a connection that fails at once', async () => {
    const dns = { readAddresses: (): Promise<string[]> => Promise.resolve([otherPublicAddress]) };
    guardedFetch = new NodeGuardedFetchService(dns, '1.2.3', failAtOnce);

    await expect(read(site, { timeoutMs: 2_000 })).rejects.toMatchObject({
      problem: GuardedFetchProblem.noAnswer,
    });
  });

  it.each(['gzip', 'br'])(
    'takes an answer without a byte as empty, also as %s',
    async (packing) => {
      pages.set('/', (_request, response) => {
        response.writeHead(503, { 'Content-Encoding': packing, 'Retry-After': '60' }).end();
      });

      const found = await guardedFetch.fetch({ address: site, maxBytes: 5, timeoutMs: 20_000 });

      expect(found).toMatchObject({ status: 503, retryAfter: '60' });
      expect(found.body).toHaveLength(0);
    },
  );

  it('checks each redirect again and stops at the fourth', async () => {
    redirect('/1', '/2', 301);
    redirect('/2', `${movedSite}/3`, 307);
    redirect('/3', '/4', 308);
    answer('/4', 'the end');

    const found = await guardedFetch.fetch({
      address: `${site}/1`,
      maxBytes: 100,
      timeoutMs: 20_000,
    });

    expect(found.address).toBe(`${movedSite}/4`);
    expect(dialled.slice(1)).toEqual([
      [publicAddress, otherPublicAddress],
      [otherPublicAddress],
      [otherPublicAddress],
    ]);

    redirect('/0', '/1');
    await expect(read(`${site}/0`)).rejects.toMatchObject({
      problem: GuardedFetchProblem.tooManyRedirects,
    });
    expect(requests.slice(4)).toEqual([
      'status.example.com/0',
      'status.example.com/1',
      'status.example.com/2',
      'moved.example.com/3',
    ]);
  });

  it.each([
    ['http://moved.example.com/', GuardedFetchProblem.addressNotAllowed],
    ['https://moved.example.com:8443/', GuardedFetchProblem.addressNotAllowed],
    ['https://127.0.0.1/', GuardedFetchProblem.addressNotAllowed],
    ['//[::1]/', GuardedFetchProblem.addressNotAllowed],
    ['https://inside.example.com/', GuardedFetchProblem.addressNotPublic],
  ])('follows no redirect to %s', async (location, problem) => {
    names.set('inside.example.com', [[privateAddress]]);
    redirect('/', location);

    await expect(read(site)).rejects.toMatchObject({ problem });
    expect(requests).toEqual(['status.example.com/']);
  });

  it('refuses http, another port, a name without a dot and a user in the address', async () => {
    const refused = [
      ...['http://status.example.com', 'ftp://status.example.com', 'file:///etc/hosts'],
      ...['https://status.example.com:8443', 'https://status.example.com:80'],
      ...['https://localhost', 'https://localhost.', 'https://status.example.com.'],
      ...['https://somebody@status.example.com', 'https://:word@status.example.com'],
      // Addresses in numbers, in every way to write them.
      ...['https://1.0.0.1', 'https://16777217', 'https://0x7f.1', 'https://0177.0.0.1'],
      ...['https://[::1]', 'https://[::ffff:127.0.0.1]', 'status.example.com', ''],
    ];

    const problems = await Promise.all(
      refused.map((address) =>
        read(address).then(
          () => `${address} was read`,
          (error: unknown) => (error as { problem: GuardedFetchProblem }).problem,
        ),
      ),
    );

    expect(problems).toEqual(refused.map(() => GuardedFetchProblem.addressNotAllowed));
    expect(dialled).toEqual([]);
  });

  it('cuts an answer that unpacks to more than its limit', async () => {
    const packed = gzipSync(Buffer.alloc(5_000_000));
    expect(packed.length).toBeLessThan(10_000);
    answer('/packed', packed, { 'Content-Encoding': 'gzip' });
    answer('/exact', 'x'.repeat(1_000));
    answer('/more', 'x'.repeat(1_001));
    let hungUp: Promise<void> | undefined;
    pages.set('/endless', (_request, response) => {
      hungUp = new Promise((resolve) => response.once('close', resolve));
      writeForEver(response);
    });
    const tooLarge = { problem: GuardedFetchProblem.answerTooLarge };

    await expect(read(`${site}/packed`, { maxBytes: 100_000 })).rejects.toMatchObject(tooLarge);
    await expect(read(`${site}/exact`)).resolves.toHaveLength(1_000);
    await expect(read(`${site}/more`)).rejects.toMatchObject(tooLarge);
    await expect(read(`${site}/endless`)).rejects.toMatchObject(tooLarge);
    await hungUp;
  });

  it('cuts an answer that never unpacks to anything', async () => {
    pages.set('/', (_request, response) => {
      response.writeHead(200, { 'Content-Encoding': 'gzip' });
      writeForEver(response, emptyMembers);
    });

    await expect(read(site, { timeoutMs: 3_000 })).rejects.toMatchObject({
      problem: GuardedFetchProblem.answerTooLarge,
    });
  });

  it('gives up after its time, also when bytes keep coming', async () => {
    let hungUp: Promise<void> | undefined;
    pages.set('/drip', (_request, response) => {
      hungUp = new Promise((resolve) => response.once('close', resolve));
      const drip = setInterval(() => response.write('x'), 10);
      response.once('close', () => clearInterval(drip));
    });
    pages.set('/silent', () => undefined);
    const timedOut = { problem: GuardedFetchProblem.timedOut };

    await expect(read(`${site}/drip`, { timeoutMs: 500 })).rejects.toMatchObject(timedOut);
    await hungUp;
    await expect(read(`${site}/silent`, { timeoutMs: 500 })).rejects.toMatchObject(timedOut);

    const silentDns = { readAddresses: (): Promise<string[]> => new Promise(() => undefined) };
    guardedFetch = new NodeGuardedFetchService(silentDns, '1.2.3', connectToTestServer);
    await expect(read(site, { timeoutMs: 100 })).rejects.toMatchObject(timedOut);
  });

  it('sends no cookie, key or referrer', async () => {
    pages.set('/1', (_request, response) => {
      response
        .writeHead(302, { Location: `${movedSite}/2`, 'Set-Cookie': 'a=b; Domain=example.com' })
        .end();
    });
    answer('/2', 'hello');

    await read(`${site}/1`);

    const sent = { 'user-agent': 'stainlex-status/1.2.3', 'accept-encoding': 'gzip' };
    expect(sentHeaders).toEqual([
      { ...sent, host: 'status.example.com', connection: 'close' },
      { ...sent, host: 'moved.example.com', connection: 'close' },
    ]);
  });

  it('says nothing of the address or of the answer when there is none that can be read', async () => {
    answer('/odd', 'hello', { 'Content-Encoding': 'br' });
    answer('/broken', 'not packed', { 'Content-Encoding': 'gzip' });
    pages.set('/cut', (_request, response) => {
      response.writeHead(200, { 'Content-Length': '100' }).write('half', () => response.destroy());
    });
    pages.set('/upgrade', (request) => {
      request.socket.end(
        'HTTP/1.1 101 Switching Protocols\r\nConnection: upgrade\r\nUpgrade: x\r\n\r\n',
      );
    });

    for (const path of ['/odd', '/broken', '/cut', '/upgrade']) {
      const error: unknown = await read(`${site}${path}`).catch((caught: unknown) => caught);

      expect(error, path).toMatchObject({
        problem: GuardedFetchProblem.noAnswer,
        message: 'The address gave no answer that can be read.',
      });
      expect(error).not.toHaveProperty('cause');
    }
  });
});

/** Writes as fast as the reader takes it, until it hangs up. */
function writeForEver(response: ServerResponse, piece: string | Buffer = 'x'.repeat(10_000)): void {
  while (!response.destroyed && response.write(piece));
  response.once('drain', () => writeForEver(response, piece));
}
