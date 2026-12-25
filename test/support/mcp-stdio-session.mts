import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

import {
  Client,
  deserializeMessage,
  type JSONRPCMessage,
  serializeMessage,
  type Transport,
} from '@modelcontextprotocol/client';
import { getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';

import type {
  IMcpStdioSession,
  IMcpStdioSessionRequest,
} from './interfaces/i-mcp-stdio-session.ts';

/** How long a server may take to exit once its stdin is closed, before its process tree is killed. */
const exitGraceMs = 5_000;

/** How long a server's last output may take to arrive after it exits, before its pipes are closed here. */
const outputDrainMs = 500;

/**
 * Kills a process and everything it started, as core's `ChildProcessService` does.
 *
 * @param child - the process: on POSIX the leader of its own group, because it was started detached.
 */
function killProcessTree(child: ChildProcessWithoutNullStreams): void {
  if (child.pid === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // The group has already gone.
  }
}

/**
 * An MCP client transport over a child process's stdio that also keeps every raw stdout line.
 *
 * @remarks
 * The SDK's own `StdioClientTransport` drops a line that is not JSON-RPC and hides the exit code, and both are
 * what the suites check (M11 task 854), so the process is started here. The framing is the SDK's.
 *
 * The session is over when the server's own process exits, not when its pipes close: a process it started, such as
 * the code tool's Deno, may hold them for as long as it lives. Such a leftover is not killed when the server ended by
 * itself, so a suite can still see the leak.
 */
class RecordingStdioTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  readonly stdoutLines: string[] = [];
  stderrText = '';

  private readonly request: IMcpStdioSessionRequest;
  private child: ChildProcessWithoutNullStreams | null = null;
  private exit: Promise<number | null> = Promise.resolve(null);
  private isKilled = false;

  constructor(request: IMcpStdioSessionRequest) {
    this.request = request;
  }

  /** Starts the server; rejects when its executable cannot be started. */
  async start(): Promise<void> {
    const { command, args, cwd, env } = this.request;
    const child = spawn(command, [...args], {
      cwd,
      env: { ...getDefaultEnvironment(), ...env },
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
    this.child = child;
    this.exit = this.watchExit(child);
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      this.stderrText += text;
    });
    child.stdin.on('error', (error) => this.onerror?.(error));
    createInterface({ input: child.stdout }).on('line', (line) => this.receive(line));
    await once(child, 'spawn');
    child.on('error', (error) => this.onerror?.(error));
  }

  /** Writes one message as one line. */
  send(message: JSONRPCMessage): Promise<void> {
    const { child } = this;
    if (child === null) {
      return Promise.reject(new Error('the MCP server has not been started'));
    }
    return new Promise((resolve, reject) => {
      child.stdin.write(serializeMessage(message), (error) => {
        if (error === null || error === undefined) {
          resolve();
        } else {
          reject(error);
        }
      });
    });
  }

  /** Closes stdin and waits for the exit. */
  async close(): Promise<void> {
    await this.closeAndReadExitCode();
  }

  /** Closes stdin, waits for the exit, kills the process tree past the grace, and gives the exit code. */
  async closeAndReadExitCode(): Promise<number | null> {
    const { child } = this;
    child?.stdin.end();
    const killTimer = setTimeout(() => {
      if (child !== null) {
        this.isKilled = true;
        killProcessTree(child);
      }
    }, exitGraceMs);
    try {
      const exitCode = await this.exit;
      return this.isKilled ? null : exitCode;
    } finally {
      clearTimeout(killTimer);
    }
  }

  /**
   * Gives the exit code once the server has exited and its output has been read, for at most
   * {@link outputDrainMs}: closing the pipes here is what makes `close` fire when another process holds them.
   */
  private watchExit(child: ChildProcessWithoutNullStreams): Promise<number | null> {
    return new Promise((resolve) => {
      child.once('exit', () => {
        const drainTimer = setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, outputDrainMs);
        child.once('close', () => clearTimeout(drainTimer));
      });
      child.once('close', (exitCode) => {
        resolve(exitCode);
        this.onclose?.();
      });
      // A server that never started emits no `close`.
      child.once('error', () => resolve(null));
    });
  }

  /** Records a stdout line and hands it on when it is a JSON-RPC message. */
  private receive(line: string): void {
    this.stdoutLines.push(line);
    try {
      this.onmessage?.(deserializeMessage(line));
    } catch (error) {
      this.onerror?.(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

/**
 * Starts a stdio MCP server and connects the shared test client to it (M8 task 727, S-12).
 *
 * @param request - the server's command, its directory and environment, and the time limit.
 * @returns the connected session; the caller closes it.
 * @throws Error when the server does not start or does not answer the handshake, with what it wrote to stderr.
 * @remarks
 * The client is MCP SDK v2 (`@modelcontextprotocol/client` 2.6.0). Its default handshake offers protocol
 * 2025-11-25, which both a generated server (SDK v1, `^1.32.3`) and stainlex's own v2 server answer (U-10).
 */
export async function createMcpStdioSession(
  request: IMcpStdioSessionRequest,
): Promise<IMcpStdioSession> {
  const transport = new RecordingStdioTransport(request);
  const { pinnedProtocolVersion } = request;
  const client = new Client(
    { name: 'stainlex-test-client', version: '0.0.0' },
    pinnedProtocolVersion === undefined
      ? {}
      : { versionNegotiation: { mode: { pin: pinnedProtocolVersion } } },
  );
  const options = { timeout: request.requestTimeoutMs };
  try {
    await client.connect(transport, options);
  } catch (error) {
    await transport.close();
    throw new Error(`the MCP server did not connect; its stderr: ${transport.stderrText}`, {
      cause: error,
    });
  }
  return {
    protocolVersion: client.getNegotiatedProtocolVersion(),
    instructions: client.getInstructions(),
    listTools: async () => (await client.listTools(undefined, options)).tools,
    callTool: (name, input) => client.callTool({ name, arguments: input }, options),
    setLogLevel: async (level): Promise<void> => {
      await client.setLoggingLevel(level, options);
    },
    stdoutLines: () => [...transport.stdoutLines],
    stderrText: () => transport.stderrText,
    close: () => transport.closeAndReadExitCode(),
  };
}
