import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { CallToolResult, JSONObject } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addMonitorFiles,
  minimalInputs,
} from '../../apps/cli/src/services/mcp-session.spec-support.js';
import {
  prepareMcpWorkspace,
  runGit,
} from '../../apps/cli/src/services/mcp-workspace.spec-support.js';
import { startEgressSentinel } from '../support/egress-sentinel.mts';
import type { IEgressSentinel } from '../support/interfaces/i-egress-sentinel.js';
import type { IMcpStdioSession } from '../support/interfaces/i-mcp-stdio-session.js';
import { createMcpStdioSession } from '../support/mcp-stdio-session.mts';
import { hashTree } from '../support/tree-manifest.mts';

/** One process of the machine's process table. */
interface IProcessEntry {
  readonly pid: number;
  readonly parentPid: number;
  readonly commandLine: string;
}

const runFile = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
const runscopeTests = join(repositoryRoot, 'test/fixtures/runscope/checkout-bucket/tests.json');

/** Real builds, on a machine other lanes load. */
const runTimeoutMs = 600_000;

const readTools = [
  'lint',
  'schema',
  'spec',
  'explain',
  'diff',
  'migrate',
  'release_status',
  'workspace_status',
];

/** Every process of the machine with its parent and command line. */
async function listProcesses(): Promise<readonly IProcessEntry[]> {
  if (process.platform === 'win32') {
    const script =
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }';
    const { stdout } = await runFile('powershell', ['-NoProfile', '-Command', script], {
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return parseProcesses(stdout);
  }
  const { stdout } = await runFile('ps', ['-eo', 'pid=,ppid=,args='], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return parseProcesses(stdout);
}

/** Reads `<pid> <parent> <command line>` lines. */
function parseProcesses(text: string): readonly IProcessEntry[] {
  return text.split(/\r?\n/u).flatMap((line) => {
    const [, pid, parentPid, commandLine] = /^\s*(\d+)\s+(\d+)\s*(.*)$/u.exec(line) ?? [];
    return pid === undefined
      ? []
      : [{ pid: Number(pid), parentPid: Number(parentPid), commandLine: commandLine ?? '' }];
  });
}

/** Every process below one, at any depth. */
function listDescendants(processes: readonly IProcessEntry[], pid: number): readonly number[] {
  return processes
    .filter((entry) => entry.parentPid === pid)
    .flatMap((entry) => [entry.pid, ...listDescendants(processes, entry.pid)]);
}

/** Whether a process is still in the process table. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The first text block of a result. */
function readText(result: CallToolResult): string {
  const [block] = result.content;
  return block?.type === 'text' ? block.text : '';
}

describe('stainlex mcp over stdio', { timeout: runTimeoutMs }, () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-mcp-e2e-'));
  let sentinel: IEgressSentinel;

  beforeAll(async () => {
    sentinel = await startEgressSentinel();
  });

  afterAll(async () => {
    await sentinel.stop();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    // Deletes several built SDKs, which takes longer than a hook's default limit on a busy machine.
  }, runTimeoutMs);

  /** The acme workspace, whose `origin` is a forge address, with what the monitor tools read. */
  function prepareWorkspace(name: string): string {
    const { directory } = prepareMcpWorkspace(mkdtempSync(join(root, `${name}-`)));
    runGit(directory, ['remote', 'set-url', 'origin', 'https://github.com/acme/sdk.git']);
    addMonitorFiles(directory, runscopeTests);
    return directory;
  }

  /** The variables of every server and command line: the recording proxy and a cache of this file's own. */
  function createEnvironment(): Readonly<Record<string, string>> {
    return { ...sentinel.environment, STAINLEX_CACHE_DIR: join(root, 'cache') };
  }

  /** Starts the built CLI's server, from a directory that is not its workspace. */
  function connect(
    directory: string,
    flags: readonly string[] = [],
    pinnedProtocolVersion?: string,
  ): Promise<IMcpStdioSession> {
    return createMcpStdioSession({
      command: process.execPath,
      args: [cliPath, 'mcp', '--cwd', directory, ...flags],
      cwd: root,
      env: createEnvironment(),
      requestTimeoutMs: runTimeoutMs,
      ...(pinnedProtocolVersion === undefined ? {} : { pinnedProtocolVersion }),
    });
  }

  /** What a command line typed in a directory prints, whatever its exit code. */
  async function runCli(directory: string, args: readonly string[]): Promise<string> {
    const { stdout } = await runFile(process.execPath, [cliPath, ...args], {
      cwd: directory,
      env: { ...env, ...createEnvironment() },
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  }

  it.each([
    ['2025-11-25', undefined],
    ['2026-07-28', '2026-07-28'],
  ])(
    'f47-acceptance-1: lists the tools of each level and returns the CLI result, protocol %s',
    async (version, pinnedProtocolVersion) => {
      const directory = prepareWorkspace('session');
      const typed = prepareWorkspace('typed');
      const reader = await connect(directory, [], pinnedProtocolVersion);
      expect(reader.protocolVersion).toBe(version);
      expect((await reader.listTools()).map(({ name }) => name)).toEqual(readTools);
      expect(readText(await reader.callTool('lint', {}))).toBe(
        await runCli(directory, ['lint', '--format', 'json']),
      );
      expect(await reader.close()).toBe(0);

      const writer = await connect(directory, ['--allow', 'write'], pinnedProtocolVersion);
      expect((await writer.listTools()).map(({ name }) => name).sort()).toEqual(
        [...readTools, 'build', 'init', 'workspace_init'].sort(),
      );
      const built = await writer.callTool('build', {});
      const printed = await runCli(typed, ['build', '--offline', '--format', 'json']);
      expect(built.isError).toBe(false);
      expect(readText(built).replaceAll(JSON.stringify(directory).slice(1, -1), '')).toBe(
        printed.replaceAll(JSON.stringify(typed).slice(1, -1), ''),
      );
      expect(hashTree(join(directory, 'out'))).toBe(hashTree(join(typed, 'out')));
      expect(await writer.close()).toBe(0);
      expect(sentinel.attempts).toEqual([]);
    },
  );

  it('writes only JSON-RPC lines to stdout across every tool', async () => {
    const session = await connect(prepareWorkspace('stdout'), [
      '--allow',
      'write',
      '--toolsets',
      'all',
    ]);
    const tools = await session.listTools();
    for (const { name } of tools) {
      await session.callTool(
        name,
        JSON.parse(JSON.stringify(minimalInputs[name] ?? {})) as JSONObject,
      );
    }
    const lines = session.stdoutLines();

    expect(lines.length).toBeGreaterThan(tools.length);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
    }
    expect(session.stderrText()).toBe('');
    expect(await session.close()).toBe(0);
    expect(sentinel.attempts).toEqual([]);
  });

  it('exits 0 when the client closes stdin', async () => {
    const session = await connect(prepareWorkspace('exit'));

    expect(await session.close()).toBe(0);
  });

  it('leaves no child process when stdin closes during a build', async () => {
    const directory = prepareWorkspace('teardown');
    const session = await connect(directory, ['--allow', 'write']);
    const build = session.callTool('build', {}).catch(() => null);
    let server: IProcessEntry | undefined;
    let children: readonly number[] = [];
    for (let attempt = 0; attempt < 60 && children.length === 0; attempt += 1) {
      const processes = await listProcesses();
      server = processes.find(
        ({ commandLine }) => commandLine.includes(cliPath) && commandLine.includes(directory),
      );
      children = server === undefined ? [] : listDescendants(processes, server.pid);
      // Listing takes milliseconds on Linux, so without a pause every attempt is over before the build spawns.
      await delay(children.length === 0 ? 250 : 0);
    }
    expect(server).toBeDefined();
    expect(children.length).toBeGreaterThan(0);

    expect(await session.close()).toBe(0);
    await build;
    await delay(500);

    expect([server?.pid ?? 0, ...children].filter(isRunning)).toEqual([]);
  });
});
