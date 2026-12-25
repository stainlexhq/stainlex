import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import type { IMcpStdioSessionRequest } from './interfaces/i-mcp-stdio-session.ts';
import { createMcpStdioSession } from './mcp-stdio-session.mts';

/**
 * Starts a child that shares the server's stdio, outlives stdin closing, and says its process id on stderr.
 * Detached on Windows alone: there Node ends an attached child with its parent, which would hide a leak, and on
 * POSIX a detached child leaves the process group a kill is sent to.
 */
const startGrandchild = `
  const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'inherit',
    detached: process.platform === 'win32',
    windowsHide: true,
  });
  process.stderr.write('grandchild ' + child.pid + '\\n');
  child.unref();
`;

/** Answers the MCP handshake with the version it was offered, one JSON-RPC line at a time. */
const answerHandshake = `
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    if (method !== 'initialize') return;
    const result = {
      protocolVersion: params.protocolVersion,
      capabilities: {},
      serverInfo: { name: 'spec', version: '0' },
    };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
  });
`;

const toRequest = (script: string): IMcpStdioSessionRequest => ({
  command: process.execPath,
  args: ['-e', script],
  cwd: '.',
  env: {},
  requestTimeoutMs: 2_000,
});

const isRunning = (processId: number): boolean => {
  try {
    process.kill(processId, 0);
    return true;
  } catch {
    return false;
  }
};

/** Waits for a killed process to leave the process table. */
async function waitUntilGone(processId: number): Promise<boolean> {
  for (let attempt = 0; attempt < 30 && isRunning(processId); attempt += 1) {
    await delay(100);
  }
  return !isRunning(processId);
}

const readGrandchildId = (text: string): number =>
  Number(/grandchild (\d+)/u.exec(text)?.[1] ?? Number.NaN);

describe('createMcpStdioSession', () => {
  let grandchildId = Number.NaN;

  afterEach(() => {
    if (!Number.isNaN(grandchildId) && isRunning(grandchildId)) {
      process.kill(grandchildId, 'SIGKILL');
    }
    grandchildId = Number.NaN;
  });

  it('kills the whole process tree of a server that ignores its stdin closing', async () => {
    const failure = await createMcpStdioSession(
      toRequest(`${startGrandchild} setInterval(() => {}, 1000);`),
    ).then(
      () => '',
      (error: Error) => error.message,
    );
    grandchildId = readGrandchildId(failure);

    expect(failure).toContain('did not connect');
    expect(grandchildId).toBeGreaterThan(0);
    expect(await waitUntilGone(grandchildId)).toBe(true);
  }, 30_000);

  it('does not wait for a grandchild that keeps the pipes open after the server exits', async () => {
    const session = await createMcpStdioSession(toRequest(`${startGrandchild}${answerHandshake}`));
    const start = performance.now();
    const exitCode = await Promise.race([session.close(), delay(10_000, 'still waiting')]);
    grandchildId = readGrandchildId(session.stderrText());

    expect(exitCode).toBe(0);
    expect(performance.now() - start).toBeLessThan(4_000);
    expect(isRunning(grandchildId)).toBe(true);
  }, 30_000);

  it('gives null as the exit code of a server it had to kill', async () => {
    const session = await createMcpStdioSession(
      toRequest(`${answerHandshake} setInterval(() => {}, 1000);`),
    );

    expect(await session.close()).toBeNull();
  }, 30_000);

  it('rejects with the stderr of a server that crashes, and at once for a missing executable', async () => {
    await expect(
      createMcpStdioSession(toRequest('console.error("boom"); process.exit(3)')),
    ).rejects.toThrow('boom');
    await expect(
      createMcpStdioSession({ ...toRequest(''), command: 'no-such-mcp-server' }),
    ).rejects.toThrow('did not connect');
  }, 30_000);
});
