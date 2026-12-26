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

/** What the server logs once it listens. The driver knows no other address, so one that is not loopback fails. */
const listeningPattern = /Listening on (http:\/\/127\.0\.0\.1:\d+)/;

/** Loads the MCP SDK that the generated server installed. */
function loadMcpSdk(): IMcpSdk {
  const load = createRequire(__filename);

  return Object.assign({}, ...sdkModules.map((name) => load(name) as Partial<IMcpSdk>)) as IMcpSdk;
}

/** Collects the lines of a stream; the promise resolves with them once it has ended. */
function collectLines(
  stream: Readable,
  onLine: (line: string) => void = () => undefined,
): Promise<string[]> {
  const lines: string[] = [];
  const reader = createInterface({ input: stream });

  reader.on('line', (line) => {
    lines.push(line);
    onLine(line);
  });

  return once(reader, 'close').then(() => lines);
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

  const log = collectLines(transport.stderr);
  const connect = createConnector(sdk, transport);

  try {
    await connect();
  } catch (error) {
    const lines = await log;

    throw new Error(`the MCP server did not start: ${String(error)}\n${lines.join('\n')}`);
  }

  return {
    url: null,
    connect,
    close: async (): Promise<string[]> => {
      await (await connect()).close();
      return log;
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
  const log: string[] = [];
  const url = await new Promise<string>((resolve, reject) => {
    void collectLines(child.stderr, (line) => {
      log.push(line);
      const [, address] = listeningPattern.exec(line) ?? [];
      if (address !== undefined) {
        resolve(address);
      }
    }).then(() => {
      reject(new Error(`the MCP server did not listen on 127.0.0.1: ${log.join('\n')}`));
    });
  });
  const connect = createConnector(sdk, new sdk.StreamableHTTPClientTransport(new URL(url)));
  let client: Promise<IMcpClient> | undefined;

  return {
    url,
    connect: (): Promise<IMcpClient> => (client = connect()),
    close: async (): Promise<string[]> => {
      try {
        await (await client)?.close();
      } finally {
        child.kill();
        await ended;
      }
      return log;
    },
  };
}
