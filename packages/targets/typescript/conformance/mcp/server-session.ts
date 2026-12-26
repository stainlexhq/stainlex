import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';

import type { IMcpClient } from './interfaces/i-mcp-client';
import type { IMcpSdk } from './interfaces/i-mcp-sdk';
import type { IMcpServerLaunch } from './interfaces/i-mcp-server-launch';
import type { IMcpServerSession } from './interfaces/i-mcp-server-session';
import type { IMcpTransport } from './interfaces/i-mcp-transport';

/** The MCP SDK's modules that hold the classes of {@link IMcpSdk}. */
const sdkModules: readonly string[] = ['index', 'stdio', 'streamableHttp'].map(
  (name) => `@modelcontextprotocol/sdk/client/${name}.js`,
);

/** What the server logs once it listens, wherever that is. */
const listeningPattern = /Listening on /;

/** The one place the driver starts it on. */
const loopbackPattern = /Listening on (http:\/\/127\.0\.0\.1:\d+)/;

/** Loads the MCP SDK that the generated server installed. */
function loadMcpSdk(): IMcpSdk {
  const load = createRequire(__filename);

  return Object.assign({}, ...sdkModules.map((name) => load(name) as Partial<IMcpSdk>)) as IMcpSdk;
}

/** Adds the lines of a stream to the log as they come; the promise resolves once the stream has ended. */
async function collectLines(
  stream: Readable,
  log: string[],
  onLine: (line: string) => void = () => undefined,
): Promise<void> {
  const reader = createInterface({ input: stream });

  reader.on('line', (line) => {
    log.push(line);
    onLine(line);
  });

  await once(reader, 'close');
}

/**
 * Waits until the server says where it listens.
 *
 * @param stderr - the server's stderr.
 * @param log - gets its lines.
 * @returns its address on 127.0.0.1.
 * @throws Error with the log when the server listens anywhere else, or ends first.
 */
export function waitForAddress(stderr: Readable, log: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = (): void => {
      reject(new Error(`the MCP server did not listen on 127.0.0.1:\n${log.join('\n')}`));
    };

    void collectLines(stderr, log, (line) => {
      const [, address] = loopbackPattern.exec(line) ?? [];

      if (address !== undefined) {
        resolve(address);
      } else if (listeningPattern.test(line)) {
        fail();
      }
    }).then(fail);
  });
}

/**
 * Limits how long a run may take, so that a call that hangs ends with what the server logged.
 *
 * @param limitMs - the limit, in milliseconds.
 * @param log - the server's log, read when the limit is reached.
 * @returns a promise that only ever rejects. It does not keep the process running.
 */
export function failAfter(limitMs: number, log: readonly string[]): Promise<never> {
  return new Promise((_resolve, reject) => {
    setTimeout(() => {
      reject(
        new Error(
          `the scenario did not end within ${limitMs} ms; the MCP server's log:\n${log.join('\n')}`,
        ),
      );
    }, limitMs).unref();
  });
}

/** Creates a client that connects on the first call of the function it gives back. */
function createConnector({ Client }: IMcpSdk, transport: IMcpTransport): () => Promise<IMcpClient> {
  const client = new Client({ name: 'stainlex-conformance', version: '0.0.0' });
  let connection: Promise<IMcpClient> | undefined;

  return () => (connection ??= client.connect(transport).then(() => client));
}

/**
 * Starts the server over stdio, which the MCP SDK's own transport does.
 *
 * @param launch - the server's arguments and environment.
 * @returns the session, already connected, so that a server that does not start fails here.
 */
export async function openStdioSession(launch: IMcpServerLaunch): Promise<IMcpServerSession> {
  const sdk = loadMcpSdk();
  const transport = new sdk.StdioClientTransport({
    command: process.execPath,
    args: launch.args,
    env: launch.environment,
    stderr: 'pipe',
  });

  if (!transport.stderr) {
    throw new Error('the MCP SDK gives no stderr of the server');
  }

  const { log } = launch;
  const ended = collectLines(transport.stderr, log);
  const connect = createConnector(sdk, transport);

  try {
    await connect();
  } catch (error) {
    await ended;

    throw new Error(`the MCP server did not start: ${String(error)}\n${log.join('\n')}`);
  }

  return {
    url: null,
    connect,
    close: async (): Promise<void> => {
      await (await connect()).close();
      await ended;
    },
  };
}

/**
 * Starts the server over HTTP, on a free port of 127.0.0.1 that the system picks.
 *
 * @param launch - the server's arguments and environment.
 * @returns the session, once the server listens.
 */
export async function openHttpSession(launch: IMcpServerLaunch): Promise<IMcpServerSession> {
  const sdk = loadMcpSdk();
  const child = spawn(process.execPath, [...launch.args, '--transport=http', '--port=0'], {
    env: launch.environment,
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
  });
  const ended = once(child, 'close');
  // A run that fails ends this process without closing the session.
  process.once('exit', () => child.kill());
  const url = await waitForAddress(child.stderr, launch.log);
  const connect = createConnector(sdk, new sdk.StreamableHTTPClientTransport(new URL(url)));
  let client: Promise<IMcpClient> | undefined;

  return {
    url,
    connect: (): Promise<IMcpClient> => (client = connect()),
    close: async (): Promise<void> => {
      try {
        await (await client)?.close();
      } finally {
        child.kill();
        await ended;
      }
    },
  };
}
