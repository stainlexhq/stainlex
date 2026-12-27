import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import {
  createServer,
  type IncomingHttpHeaders,
  type OutgoingHttpHeaders,
  request as sendRequest,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

import type {
  IMcpAnswer,
  IMcpFakeApi,
  IMcpHttpServer,
  IMcpHttpSuite,
  IMcpHttpTarget,
  IMcpRequestOptions,
  IMcpStartOptions,
} from './interfaces/i-mcp-http-server.js';
import { resolveSuiteScratchRoot, testTimeoutMs } from './e2e-support.js';
import {
  buildMcpFixtureSdk,
  installMcpServer,
  mcpSdkOutputPath,
  mcpServerPath,
  seededDeno,
} from './mcp-server-support.js';

/** Stops the server when its stdin gets a line, as a signal does: Windows can only kill a process of another one. */
const stopPreload = `process.stdin.on('data', () => process.emit('SIGTERM'));
process.stdin.unref();`;

/**
 * Runs code in this process: code is one line, a method and a path, or several with `;` between them, each sent to the
 * gate as the sandbox would. The two hundred calls of a suite would otherwise start Deno two hundred times. `wait` never
 * ends by itself.
 */
const sandboxPreload = `const runner = require('./dist/code-tool-runner.js');
const deno = require('./dist/deno-path.js');
deno.findDeno = () => 'deno';
deno.checkDenoVersion = async () => {};
runner.runSandbox = async ({ request, signal }) => {
  if (request.code === 'wait') {
    console.error('run started');
    await new Promise((resolve) => {
      const timer = setInterval(() => {}, 1000);
      signal.addEventListener('abort', () => { clearInterval(timer); console.error('run stopped'); resolve(); });
    });
    return { isError: true, value: '', log: '', errors: 'stopped' };
  }
  let answer;
  for (const line of request.code.split('; ')) {
    const [method, path] = line.split(' ');
    answer = await fetch(request.gateUrl + path, { method });
  }
  return { isError: !answer.ok, value: await answer.text(), log: '', errors: answer.ok ? '' : 'refused ' + answer.status };
};`;

/**
 * Starts the compiled server over HTTP, on a port of its own unless the options say where.
 *
 * @param serverDirectory - the server's package directory.
 * @param options - the server's options besides the transport.
 * @param env - the environment variables the server has besides the system's.
 * @param startOptions - whether code runs in Deno, and the limits to lower.
 * @returns the server, once it says where it listens.
 * @throws Error with its log when it does not start.
 */
export async function startMcpHttpServer(
  serverDirectory: string,
  options: readonly string[] = [],
  env: Readonly<Record<string, string>> = {},
  { isSandboxReal = false, limits }: IMcpStartOptions = {},
): Promise<IMcpHttpServer> {
  const used = Object.entries({
    'stop-on-input.cjs': stopPreload,
    ...(isSandboxReal ? {} : { 'plain-sandbox.cjs': sandboxPreload }),
    ...(limits === undefined
      ? {}
      : {
          'limits.cjs': `Object.assign(require('./dist/http-limits.js').httpLimits, ${JSON.stringify(limits)});`,
        }),
  });
  for (const [name, content] of used) {
    writeFileSync(join(serverDirectory, name), content);
  }
  const requires = used.flatMap(([name]) => ['--require', join(serverDirectory, name)]);
  const isPlaced = options.some((option) => /^--(?:port|socket)=/u.test(option));
  const child: ChildProcessWithoutNullStreams = spawn(
    process.execPath,
    [
      ...requires,
      'dist/index.js',
      '--transport=http',
      ...(isPlaced ? [] : ['--port=0']),
      '--log-format=json',
      ...options,
    ],
    { cwd: serverDirectory, env: { ...getDefaultEnvironment(), ...env }, windowsHide: true },
  );
  // Not `exit`, which can come before the last of its log.
  const exit = once(child, 'close');
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    log += text;
  });
  await vi.waitFor(
    () => {
      if (child.exitCode === null && !log.includes('Listening on')) {
        throw new Error(`the server does not listen; its log: ${log}`);
      }
    },
    { timeout: 60_000, interval: 50 },
  );
  if (child.exitCode !== null) {
    await exit;
    throw new Error(`the server did not start; its log: ${log}`);
  }
  const port = Number(/Listening on http:\/\/\S+:(\d+)/u.exec(log)?.[1] ?? 0);
  const waitForExit = async (): Promise<number | null> => {
    const [exitCode] = (await exit) as [number | null];
    return exitCode;
  };
  return {
    port,
    url: `http://127.0.0.1:${String(port)}/`,
    log: () => log,
    requestStop: (): void => {
      child.stdin.write('stop\n');
    },
    waitForExit,
    kill: async (): Promise<void> => {
      child.kill('SIGKILL');
      await exit;
    },
  };
}

/**
 * Sends one raw request, exactly as given.
 *
 * @param target - the port or the socket.
 * @param options - the method, path, headers and body; `POST /` with a JSON body by default.
 * @returns the answer, its body as text.
 */
export function sendToMcpServer(
  target: IMcpHttpTarget,
  { method = 'POST', path = '/', headers = {}, body = '' }: IMcpRequestOptions = {},
): Promise<IMcpAnswer> {
  const isJson = method === 'POST';
  const sent: OutgoingHttpHeaders = {
    ...(isJson
      ? {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
        }
      : {}),
    ...headers,
  };
  return new Promise((resolve, reject) => {
    const place =
      target.socketPath === undefined
        ? { host: '127.0.0.1', port: target.port }
        : { socketPath: target.socketPath };
    const call = sendRequest(
      { ...place, method, path, headers: sent, agent: false },
      (response) => {
        let text = '';
        response.setEncoding('utf8').on('data', (part: string) => {
          text += part;
        });
        response.once('error', reject);
        response.once('end', () => {
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text });
        });
      },
    );
    call.once('error', reject);
    call.end(body);
  });
}

/**
 * Writes the message of one tool call.
 *
 * @param name - the tool.
 * @param input - its arguments.
 * @returns the JSON-RPC request.
 */
export function toToolCall(name: string, input: Readonly<Record<string, string>>): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: input },
  });
}

/**
 * Connects the official MCP client to a server.
 *
 * @param url - the server's address.
 * @param headers - the headers it sends with every request.
 * @returns the connected client; the caller closes it.
 */
export async function connectMcpClient(
  url: string,
  headers: Readonly<Record<string, string>> = {},
): Promise<Client> {
  const client = new Client({ name: 'stainlex-test-client', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { ...headers } } }),
  );
  return client;
}

/**
 * Starts an API that says who called it: its answer names the credential's owner, never the credential. It answers 401
 * to `sk-secret-expired`, and to `sk-secret-expiring` for anything but a POST.
 *
 * @returns the API, with what it was sent.
 */
export async function startMcpFakeApi(): Promise<IMcpFakeApi> {
  const credentials: string[] = [];
  const requests: string[] = [];
  const toOwner = ({ authorization = '' }: IncomingHttpHeaders): string =>
    /^Bearer sk-secret-(.+)$/u.exec(authorization)?.[1] ?? 'nobody';
  const server: Server = createServer((request, response) => {
    credentials.push(request.headers.authorization ?? 'none');
    requests.push(
      `${request.method ?? ''} ${request.url ?? ''} ${JSON.stringify(request.headers)}`,
    );
    response.setHeader('content-type', 'application/json');
    const owner = toOwner(request.headers);
    if (owner === 'expired' || (owner === 'expiring' && request.method !== 'POST')) {
      response.writeHead(401).end('{"message":"expired"}');
      return;
    }
    if (owner === 'lapsing') {
      // The first request may have taken effect; the token is refused only for the next one.
      response.setHeader('retry-after-ms', '1');
      response.writeHead(credentials.length === 1 ? 503 : 401).end('{"message":"expired"}');
      return;
    }
    response.end(JSON.stringify({ id: '1', name: `owner:${owner}` }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    credentials,
    requests,
    close: async (): Promise<void> => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/**
 * Builds and installs the fixture's server before the suite it is called in, starts an API for it, and ends every server
 * after the test that started it.
 *
 * @param name - the name of the suite's scratch directory.
 * @returns what the suite's tests use.
 */
export function useMcpHttpSuite(name: string): IMcpHttpSuite {
  const scratchRoot = resolveSuiteScratchRoot(name);
  const serverDirectory = join(scratchRoot, mcpSdkOutputPath, mcpServerPath);
  const servers: IMcpHttpServer[] = [];
  let api: IMcpFakeApi | undefined;
  const requireApi = (): IMcpFakeApi => {
    if (api === undefined) {
      throw new Error('the suite has not begun');
    }
    return api;
  };
  const buildEnvironment = (): Readonly<Record<string, string>> => ({
    ACME_API_KEY: 'sk-secret-operator',
    ACME_BASE_URL: requireApi().url,
    DENO_PATH: seededDeno,
  });

  const start: IMcpHttpSuite['start'] = async (
    options,
    env = buildEnvironment(),
    startOptions = {},
  ): Promise<IMcpHttpServer> => {
    const server = await startMcpHttpServer(serverDirectory, options, env, startOptions);
    servers.push(server);
    return server;
  };

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    await buildMcpFixtureSdk(scratchRoot, ', options: { mcp_server: true }');
    await installMcpServer(serverDirectory);
    api = await startMcpFakeApi();
  }, testTimeoutMs);

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.kill()));
    requireApi().credentials.length = 0;
    requireApi().requests.length = 0;
  });

  afterAll(async () => {
    await api?.close();
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }, testTimeoutMs);

  return {
    scratchRoot,
    serverDirectory,
    api: requireApi,
    environment: buildEnvironment,
    start,
  };
}
