import type { IncomingMessage } from 'node:http';
import { request as openRequest } from 'node:https';
import { isIP, type TcpNetConnectOpts } from 'node:net';
import { PassThrough, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import { createGunzip } from 'node:zlib';

import {
  GuardedFetchFailedException,
  GuardedFetchProblem,
  type IDnsLookup,
  type IGuardedAnswer,
  type IGuardedFetch,
  type IGuardedRequest,
} from '@stainlex/status-server';

import { isPublicAddress } from './public-address.function.js';

/** How many redirects are followed. */
const maxRedirects = 3;

/** The statuses that send the reader to another address. */
const redirectStatuses = [301, 302, 303, 307, 308];

/** The only port that is called. */
const httpsPort = 443;

/**
 * How long one of several addresses may take to connect before the next is tried. Node's own quarter of a second is less
 * than a far host needs.
 */
const nextAddressAfterMs = 1_000;

/** What the connection is opened with. Node hands the options of TCP on, though its types of TLS do not name them. */
type SecureConnectionOptions = ConnectionOptions &
  Pick<TcpNetConnectOpts, 'autoSelectFamily' | 'autoSelectFamilyAttemptTimeout'>;

/**
 * Calls an address that a person typed, with Node's own `https` (F50, design of the hub §H4.2, task 1852). It keeps no
 * connection and no cookie, and uses no proxy of the environment.
 */
export class NodeGuardedFetchService implements IGuardedFetch {
  /**
   * @param dns - finds the IP addresses of a name.
   * @param version - the version of stainlex, for the `User-Agent`.
   * @param openConnection - opens the connection. **Only specs give one,** to reach a server on this machine after
   *   every check has passed; it is never a setting.
   */
  constructor(
    private readonly dns: Pick<IDnsLookup, 'readAddresses'>,
    private readonly version: string,
    private readonly openConnection: (options: SecureConnectionOptions) => TLSSocket = connect,
  ) {}

  /** @inheritdoc */
  async fetch(request: IGuardedRequest): Promise<IGuardedAnswer> {
    const signal = AbortSignal.timeout(request.timeoutMs);
    // Not everything below hears the signal, such as the DNS, so the time is watched here too.
    const timeIsOver = new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(toFailure(GuardedFetchProblem.timedOut)));
    });
    try {
      return await Promise.race([this.follow(request, signal), timeIsOver]);
    } catch (error) {
      if (error instanceof GuardedFetchFailedException) {
        throw error;
      }
      // What Node says may hold the address, so it goes no further.
      throw toFailure(signal.aborted ? GuardedFetchProblem.timedOut : GuardedFetchProblem.noAnswer);
    }
  }

  /** Reads the address, and each one it leads on to, every one of them checked from the start. */
  private async follow(request: IGuardedRequest, signal: AbortSignal): Promise<IGuardedAnswer> {
    let url = requireAllowedUrl(request.address);
    for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
      const response = await this.send(url, request.entityTag, signal);
      const { statusCode = 0, headers } = response;
      if (headers.location === undefined || !redirectStatuses.includes(statusCode)) {
        return {
          address: url.href,
          status: statusCode,
          entityTag: headers.etag ?? null,
          retryAfter: headers['retry-after'] ?? null,
          body: await readBody(response, request.maxBytes),
        };
      }
      response.destroy();
      url = requireAllowedUrl(headers.location, url.href);
    }
    throw toFailure(GuardedFetchProblem.tooManyRedirects);
  }

  /** Sends one request to an address of the name that was checked just now. */
  private async send(
    url: URL,
    entityTag: string | undefined,
    signal: AbortSignal,
  ): Promise<IncomingMessage> {
    const addresses = await this.findPublicAddresses(url.hostname);
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const outgoing = openRequest(url, {
        signal,
        headers: {
          'User-Agent': `stainlex-status/${this.version}`,
          'Accept-Encoding': 'gzip',
          ...(entityTag === undefined ? {} : { 'If-None-Match': entityTag }),
        },
        // Without it Node takes 80 for the usual port of a connection made here, and writes it into `Host`.
        defaultPort: httpsPort,
        createConnection: () => this.connectTo(url.hostname, addresses),
      });
      outgoing.on('response', resolve);
      outgoing.on('error', reject);
      // Such as an answer that wants to change the protocol, which Node ends without an error.
      outgoing.on('close', () => reject(toFailure(GuardedFetchProblem.noAnswer)));
      outgoing.end();
    });
  }

  /** @returns every address of the name; rejects when it has none, or one that is not public. */
  private async findPublicAddresses(name: string): Promise<string[]> {
    const addresses = await this.dns.readAddresses(name);
    if (addresses.length === 0) {
      throw toFailure(GuardedFetchProblem.nameUnknown);
    }
    if (!addresses.every(isPublicAddress)) {
      throw toFailure(GuardedFetchProblem.addressNotPublic);
    }
    return addresses;
  }

  /**
   * Connects to one of the addresses that were checked. The name is not looked up again, or a second answer of the DNS
   * could lead inside; the certificate must still be one for the name.
   */
  private connectTo(name: string, addresses: readonly string[]): TLSSocket {
    const checked = addresses.map((address) => ({ address, family: isIP(address) }));
    return this.openConnection({
      host: name,
      port: httpsPort,
      servername: name,
      // Said here, because a variable of the environment can switch it off for the whole process.
      rejectUnauthorized: true,
      autoSelectFamily: true,
      autoSelectFamilyAttemptTimeout: nextAddressAfterMs,
      // Not at once: a connection that fails there and then would report it before `https` listens, which ends the process.
      lookup: (_name, _options, callback) => {
        setImmediate(callback, null, checked);
      },
    });
  }
}

/** @returns the exception for a problem. */
function toFailure(problem: GuardedFetchProblem): GuardedFetchFailedException {
  return new GuardedFetchFailedException(problem);
}

/**
 * @param address - what was typed, or where a redirect leads.
 * @param base - the address that the redirect came from.
 * @returns the address without its fragment, once it is `https` on port 443 at a name with a dot, and has no user in it.
 */
function requireAllowedUrl(address: string, base?: string): URL {
  const url = URL.parse(address, base);
  if (url === null || !hasAllowedParts(url)) {
    throw toFailure(GuardedFetchProblem.addressNotAllowed);
  }
  url.hash = '';
  return url;
}

/** @returns whether the scheme, the port, the user and the host are allowed. */
function hasAllowedParts({ protocol, port, username, password, hostname }: URL): boolean {
  const isPlainHttps = protocol === 'https:' && `${port}${username}${password}` === '';
  const labels = hostname.split('.');
  const isDottedName = labels.length > 1 && !labels.includes('');
  // `URL` has turned every way to write a version 4 address, such as one number, into the usual one.
  return isPlainHttps && isDottedName && !hostname.startsWith('[') && isIP(hostname) === 0;
}

/** @returns what unpacks the body. Only `gzip` was asked for: another packing fails at its first byte. */
function createDecoder({ headers }: IncomingMessage): Transform {
  switch (headers['content-encoding']?.toLowerCase() ?? 'identity') {
    case 'identity':
      return new PassThrough();
    case 'gzip':
      return createGunzip();
    default:
      return new Transform({
        transform: (_piece, _encoding, callback) =>
          callback(toFailure(GuardedFetchProblem.noAnswer)),
      });
  }
}

/**
 * Reads a body, and hangs up as soon as it has more bytes than it may, packed or unpacked: packed bytes without end can
 * unpack to nothing.
 *
 * @remarks
 * The bytes are copied into one piece of memory of a fixed size: a body sent byte by byte would otherwise take many times
 * its length.
 */
async function readBody(response: IncomingMessage, maxBytes: number): Promise<Uint8Array> {
  const body = new Uint8Array(maxBytes);
  let packedLength = 0;
  let length = 0;
  const count = async function* (pieces: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    for await (const piece of pieces) {
      packedLength += piece.length;
      assertWithin(packedLength, maxBytes);
      yield piece;
    }
  };
  const keep = async (pieces: AsyncIterable<Uint8Array>): Promise<void> => {
    for await (const piece of pieces) {
      assertWithin(length + piece.length, maxBytes);
      body.set(piece, length);
      length += piece.length;
    }
  };
  try {
    await pipeline(response, count, createDecoder(response), keep);
  } catch (error) {
    // A whole answer without a body, such as a 503, may name a packing, and nothing is no packed text.
    if (!response.complete || packedLength > 0) {
      throw error;
    }
  }
  return body.slice(0, length);
}

/** Refuses a length over the limit. */
function assertWithin(length: number, maxBytes: number): void {
  if (length > maxBytes) {
    throw toFailure(GuardedFetchProblem.answerTooLarge);
  }
}
