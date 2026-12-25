import { execFile } from 'node:child_process';
import { type ChannelListener, subscribe, unsubscribe } from 'node:diagnostics_channel';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect, Socket } from 'node:net';
import { promisify } from 'node:util';

import { EnvService } from '@stainlex/core';

import type {
  IClientSocketMessage,
  IEgressAttempt,
  IEgressRecord,
  IEgressSentinel,
} from './interfaces/i-egress-sentinel.js';

/** The host the proxy binds to: loopback only. */
const loopbackHost = '127.0.0.1';

/** The channel Node publishes every client socket on, before it connects. */
const clientSocketChannel = 'net.client.socket';

/** The host the process-watch control names; its lookup is answered locally, never by DNS. */
export const egressControlHost = 'egress-control.invalid';

/** The hosts a request may name and still stay on this machine. */
const loopbackNames: readonly string[] = ['localhost', '::1', '[::1]'];

/**
 * Tells whether a host or an IP address is on the loopback interface.
 *
 * @param host - a name or an address, as a client named it.
 * @returns whether it is `localhost`, `::1` or in `127.0.0.0/8`.
 */
export function isLoopbackHost(host: string): boolean {
  return loopbackNames.includes(host) || /^127\.\d+\.\d+\.\d+$/u.test(host);
}

/**
 * Tells whether a `net.client.socket` message is the documented `{ socket }` shape.
 *
 * @param message - what the channel published; Node's `ChannelListener` types it `unknown`, and
 *   under `strictFunctionTypes` no listener may declare a narrower parameter, so it is narrowed here.
 * @returns whether it carries a `net.Socket`.
 */
function isClientSocketMessage(message: unknown): message is IClientSocketMessage {
  return message instanceof Object && 'socket' in message && message.socket instanceof Socket;
}

/**
 * Records one client socket's DNS lookup host and connection attempt address, beyond loopback.
 *
 * @param socket - the socket, before it connects.
 * @param record - where attempts and the loopback count go.
 */
function watchSocket(socket: Socket, record: IEgressRecord): void {
  socket.once('lookup', (_error: Error | null, _address: string, _family: number, host: string) => {
    if (!isLoopbackHost(host)) {
      record.attempts.push({ source: 'process', target: host });
    }
  });
  socket.once('connectionAttempt', (ip: string) => {
    if (isLoopbackHost(ip)) {
      record.loopbackConnectionCount += 1;
      return;
    }
    record.attempts.push({ source: 'process', target: ip });
  });
}

/**
 * Starts the recording proxy: every plain request and every `CONNECT` is recorded and refused.
 *
 * @param record - where attempts go.
 * @returns the server and its URL.
 * @throws Error when the server is not listening on a TCP port.
 */
async function startRecordingProxy(record: IEgressRecord): Promise<[Server, string]> {
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    record.attempts.push({ source: 'proxy', target: request.url ?? '' });
    response.writeHead(403).end();
  });
  server.on('connect', (request: IncomingMessage, socket: Socket) => {
    record.attempts.push({ source: 'proxy', target: request.url ?? '' });
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, loopbackHost, resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the egress proxy is not listening on a TCP port');
  }
  return [server, `http://${loopbackHost}:${String(address.port)}`];
}

/**
 * Starts the egress sentinel: a recording proxy for child processes and a watch on the test
 * process's own sockets. Neither forwards anything, so a request beyond localhost is recorded and
 * fails; it is never sent.
 *
 * @returns the started sentinel.
 * @remarks
 * - What it covers: every socket the test process opens through `net` (and so `http`, `https`,
 *   `tls` and undici's `fetch`), and every child process started with the inherited environment
 *   (npm, uv, go) that honours the proxy variables.
 * - What it misses: children the process runner starts with an isolated environment (`PATH`,
 *   `SYSTEMROOT`, `TEMP`, `TMP`), which get neither the proxy variables nor a watch. Those are the
 *   repository's git commands (local paths and a local bare mirror) and the merge vet's checkers
 *   (tsc, pyright); a host one of them named would go unseen.
 * - The process watch subscribes to `net.client.socket` and records each socket's DNS `lookup` host
 *   and each `connectionAttempt` address, so a lookup that fails is recorded too.
 */
export async function startEgressSentinel(): Promise<IEgressSentinel> {
  const record: IEgressRecord = { attempts: [], loopbackConnectionCount: 0 };
  const onClientSocket: ChannelListener = (message) => {
    if (isClientSocketMessage(message)) {
      watchSocket(message.socket, record);
    }
  };
  subscribe(clientSocketChannel, onClientSocket);
  const [server, proxyUrl] = await startRecordingProxy(record);
  const noProxy = `${loopbackHost},localhost,::1`;
  return {
    proxyUrl,
    environment: {
      HTTP_PROXY: proxyUrl,
      HTTPS_PROXY: proxyUrl,
      ALL_PROXY: proxyUrl,
      http_proxy: proxyUrl,
      https_proxy: proxyUrl,
      all_proxy: proxyUrl,
      NO_PROXY: noProxy,
      no_proxy: noProxy,
    },
    attempts: record.attempts,
    get loopbackConnectionCount(): number {
      return record.loopbackConnectionCount;
    },
    clear: (): void => {
      record.attempts.length = 0;
    },
    stop: async (): Promise<void> => {
      unsubscribe(clientSocketChannel, onClientSocket);
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/**
 * The positive controls, which send nothing beyond this machine (shared by the M7 releases flow and the M11 MCP
 * acceptance, task 852):
 * - the proxy: a child Node, told to use the proxy environment, fetches a `.invalid` host; the proxy
 *   records the `CONNECT` and refuses it;
 * - the process watch: a socket of this process names {@link egressControlHost}, whose lookup is answered
 *   locally with `0.0.0.0`, so the watch must record the non-loopback host and address; the connect
 *   fails on this machine (refused) and no DNS query is made.
 *
 * @param sentinel - the started sentinel, whose environment the process already carries.
 * @returns what the sentinel recorded.
 */
export async function runEgressControl(sentinel: IEgressSentinel): Promise<IEgressAttempt[]> {
  const script = "fetch('https://example.invalid/').then(() => 0, () => process.exit(1))";
  await promisify(execFile)(process.execPath, ['-e', script], {
    env: new EnvService().resolveChildEnvironment({ NODE_USE_ENV_PROXY: '1' }),
  }).catch(() => null);
  const socket = connect({
    host: egressControlHost,
    port: 9,
    autoSelectFamily: false,
    lookup: (_host, _options, callback) => {
      callback(null, '0.0.0.0', 4);
    },
  });
  await new Promise<void>((resolve) => {
    socket.once('error', () => resolve());
    socket.once('connect', () => resolve());
  });
  socket.destroy();
  return [...sentinel.attempts];
}
