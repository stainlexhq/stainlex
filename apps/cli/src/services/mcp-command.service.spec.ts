import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cwd, execPath } from 'node:process';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import type { IBuildOutcome, IStainlexCore } from '@stainlex/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { CommandRegistrationService } from './command-registration.service.js';
import { ExitCodeService } from './exit-code.service.js';
import { McpServerService } from './mcp-server.service.js';
import { McpToolCallService } from './mcp-tool-call.service.js';

/** The protocol revisions a client may open with: today's `initialize`, or pinned to 2026-07-28. */
const protocolPins = [null, '2026-07-28'] as const;

const passingOutcome: IBuildOutcome = {
  diagnostics: [],
  writtenTargets: [],
  failedTargets: [],
  error: null,
  isFailing: false,
};

/** One `stainlex mcp` run in progress, and what a spec drives it with. */
interface IMcpSession {
  /** Settles with the run's exit code. */
  readonly finished: Promise<ExitCode>;
  /** The top-level run, as the `mcp` command sees it. */
  readonly commandRun: ICommandRun;
  readonly reporter: CapturingReporter;
  readonly hostProcess: FakeHostProcess;
}

/** A session with a connected client. */
interface IMcpClientSession extends IMcpSession {
  readonly client: Client;
}

/** A session over a pair of streams, as a client process runs it. */
interface IMcpStreamSession extends IMcpSession {
  readonly stdin: PassThrough;
}

/** A fake pipeline whose `lint` hangs on a real child process until `kill` ends it. */
interface IChildCore {
  readonly stainlexCore: IStainlexCore;
  /** Settles once `lint` was called. */
  readonly started: Promise<void>;
  /** The kills it received. */
  readonly kills: string[];
  /** The child its `lint` started; `null` before that. */
  readonly readChild: () => ChildProcess | null;
}

/** A fake pipeline whose `lint` passes at once. */
function createFakeCore(overrides: Partial<IStainlexCore> = {}): IStainlexCore {
  return {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: () => Promise.reject(new Error('This spec runs no build.')),
    lint: () => Promise.resolve(passingOutcome),
    transformSpec: () => Promise.reject(new Error('This spec runs no spec --transformed.')),
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...overrides,
  };
}

/** A fake pipeline whose `lint` starts a child that outlives everything but `kill`. */
function createChildCore(): IChildCore {
  const kills: string[] = [];
  const { promise: started, resolve: start } = Promise.withResolvers<void>();
  let child: ChildProcess | null = null;
  const stainlexCore = createFakeCore({
    lint: async () => {
      child = spawn(execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      const exited = once(child, 'exit');
      await once(child, 'spawn');
      start();
      await exited;
      return passingOutcome;
    },
    kill: () => {
      kills.push('kill');
      child?.kill('SIGKILL');
    },
  });
  return { stainlexCore, started, kills, readChild: () => child };
}

/** Runs one command line of the program, over fake pipelines, and returns once its commands are registered. */
function startProgram(
  args: readonly string[],
  nestedCore: IStainlexCore = createFakeCore(),
): IMcpSession {
  const reporter = new CapturingReporter();
  const hostProcess = new FakeHostProcess();
  const cores = [createFakeCore(), nestedCore];
  const registerSpy = vi.spyOn(CommandRegistrationService.prototype, 'register');
  const finished = new CliProgramService(
    () => cores.shift() ?? createFakeCore(),
    reporter,
    new ExitCodeService(),
    hostProcess,
  ).run(['node', 'stainlex', ...args], cwd());
  const commandRun = registerSpy.mock.calls[0]?.[1];
  if (commandRun === undefined) {
    throw new Error('the run registered no commands');
  }
  return { finished, commandRun, reporter, hostProcess };
}

/** Serves the next session over the given in-memory or stream transport instead of the process's own stdio. */
function serveOver(transport: ReturnType<McpServerService['createTransport']>): void {
  vi.spyOn(McpServerService.prototype, 'createTransport').mockReturnValue(transport);
}

/** Starts `stainlex mcp` with a connected client. */
async function connect(
  args: readonly string[] = [],
  pin: string | null = null,
): Promise<IMcpClientSession> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  serveOver(serverSide);
  const session = startProgram(['mcp', ...args]);
  const client = new Client(
    { name: 'stainlex-spec', version: '0.0.0' },
    pin === null ? {} : { versionNegotiation: { mode: { pin } } },
  );
  await client.connect(clientSide);
  return { ...session, client };
}

/** Starts `stainlex mcp` over a pair of streams. */
function startOverStreams(nestedCore?: IStainlexCore): IMcpStreamSession {
  const stdin = new PassThrough();
  serveOver(new StdioServerTransport(stdin, new PassThrough()));
  return { ...startProgram(['mcp'], nestedCore), stdin };
}

/** Runs `lint` as a tool call does. */
function runNestedLint(commandRun: ICommandRun): Promise<ICommandLineResult> {
  return commandRun.runCommandLine({
    arguments: ['lint', '--format=json'],
    startDirectory: cwd(),
    cancelSignal: new AbortController().signal,
  });
}

/** Whether a run is still going after every pending callback has had its turn. */
async function isStillRunning(finished: Promise<ExitCode>): Promise<boolean> {
  const running = Symbol('running');
  const pause = new Promise<symbol>((resolve) => {
    setTimeout(() => resolve(running), 50);
  });
  return (await Promise.race([finished, pause])) === running;
}

describe('stainlex mcp', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(protocolPins)('serves a client that opens with protocol pin %s', async (pin) => {
    const { client, finished } = await connect([], pin);

    expect(client.getServerVersion()).toMatchObject({ name: 'stainlex', version: '9.9.9' });
    await client.close();
    expect(await finished).toBe(ExitCode.success);
  });

  it('initializes with instructions under 4,096 characters at remote with all toolsets', async () => {
    const { client, finished } = await connect(['--allow', 'remote', '--toolsets', 'all']);
    const instructions = client.getInstructions() ?? '';

    expect(instructions.length).toBeGreaterThan(0);
    expect(instructions.length).toBeLessThan(4096);
    for (const line of ['get-started: 5 tools', 'monitor: 8 tools', 'postman: 3 tools']) {
      expect(instructions).toContain(`- ${line}\n`);
    }
    expect(instructions).not.toContain('agents');
    await client.close();
    await finished;
  });

  it('opens the instructions with the when-to-use sentence and names the access level', async () => {
    const { client, finished } = await connect();
    const instructions = client.getInstructions() ?? '';

    expect(instructions).toMatch(
      /^Use these tools to lint, explain, migrate, diff and build a stainlex\.yml project with stainlex\.\n/u,
    );
    expect(instructions).toContain('Access level: read.');
    expect(instructions).toContain('--allow write');
    expect(instructions).toContain('--toolsets all');
    expect(instructions).toContain('- get-started: 4 tools\n');
    await client.close();
    await finished;
  });

  it('stays open until the transport closes', async () => {
    const { client, finished } = await connect();

    expect(await isStillRunning(finished)).toBe(true);
    await client.close();
    expect(await finished).toBe(ExitCode.success);
  });

  it('resolves when stdin ends', async () => {
    const { stdin, finished } = startOverStreams();

    expect(await isStillRunning(finished)).toBe(true);
    stdin.end();
    expect(await finished).toBe(ExitCode.success);
  });

  it('kills every live nested core when stdin ends mid-call', async () => {
    const nested = createChildCore();
    const { stdin, finished, commandRun, hostProcess } = startOverStreams(nested.stainlexCore);
    const killsAtExit: number[] = [];
    vi.spyOn(hostProcess, 'exit').mockImplementation((code) => {
      hostProcess.exitCodes.push(code);
      killsAtExit.push(nested.kills.length);
    });
    const call = runNestedLint(commandRun);
    await nested.started;
    expect(nested.kills).toEqual([]);

    stdin.end();

    expect(await finished).toBe(ExitCode.success);
    expect(nested.kills).toEqual(['kill']);
    // At once and after the kill: the interrupted pipeline would go on in this process, and could start another child.
    expect(hostProcess.exitCodes).toEqual([ExitCode.success]);
    expect(killsAtExit).toEqual([1]);
    await call;
    expect(nested.readChild()?.signalCode).toBe('SIGKILL');
  });

  it('ends the session with exit 3 on an unhandled rejection, killing live cores', async () => {
    const nested = createChildCore();
    const { finished, commandRun, hostProcess, reporter } = startOverStreams(nested.stainlexCore);
    const call = runNestedLint(commandRun);
    await nested.started;

    hostProcess.emit('unhandledRejection', new Error('a stray promise'));

    expect(nested.kills).toEqual(['kill']);
    expect(hostProcess.exitCodes).toEqual([ExitCode.internal]);
    expect(reporter.stderr).toContain('internal error: a stray promise\n');
    expect(reporter.stdout).toBe('');
    expect(await finished).toBe(ExitCode.internal);
    await call;
    expect(hostProcess.listenerCount('unhandledRejection')).toBe(0);
    expect(hostProcess.listenerCount('uncaughtException')).toBe(0);
  });

  it('removes the result folder before a crash or a closed stdin ends the process', async () => {
    const closeSpy = vi.spyOn(McpToolCallService.prototype, 'close');
    const crashed = startOverStreams();
    const exitSpy = vi.spyOn(crashed.hostProcess, 'exit');
    // The commands are registered first, before anything is read from the client.
    await vi.waitFor(() => expect(crashed.hostProcess.listenerCount('unhandledRejection')).toBe(1));
    crashed.hostProcess.emit('unhandledRejection', new Error('a stray promise'));
    expect(closeSpy.mock.invocationCallOrder[0]).toBeLessThan(
      exitSpy.mock.invocationCallOrder[0] ?? 0,
    );
    await crashed.finished;

    closeSpy.mockClear();
    const ended = startOverStreams();
    ended.stdin.end();
    await ended.finished;
    expect(closeSpy).toHaveBeenCalled();
  });

  it('says on stderr what it could not read, and goes on serving', async () => {
    const { reporter, stdin, finished } = startOverStreams();

    stdin.write('{"not":"JSON-RPC"}\n');

    expect(await isStillRunning(finished)).toBe(true);
    expect(reporter.stderr).toMatch(/^mcp: .+\n$/u);
    expect(reporter.stdout).toBe('');
    stdin.end();
    expect(await finished).toBe(ExitCode.success);
  });

  it('closes on the interrupt signal and the run exits 130', async () => {
    const { finished, hostProcess } = await connect();

    hostProcess.emit('SIGINT');

    expect(await finished).toBe(ExitCode.interrupted);
    expect(hostProcess.exitCodes).toEqual([]);
  });

  it('refuses --config on mcp with exit 2', async () => {
    const { finished, reporter } = startProgram(['mcp', '--config', 'stainless.yml']);

    expect(await finished).toBe(ExitCode.usage);
    expect(reporter.stderr).toContain('error: --config does not apply to stainlex mcp');
  });

  it('refuses a --cwd that is not a directory', async () => {
    const file = fileURLToPath(import.meta.url);
    for (const directory of [file, `${file}-missing`]) {
      const { finished, reporter } = startProgram(['mcp', '--cwd', directory]);

      expect(await finished).toBe(ExitCode.usage);
      expect(reporter.stderr).toBe(`error: --cwd ${directory} is not a directory.\n`);
    }
  });

  it('refuses an unknown toolset with exit 2', async () => {
    const { finished, reporter } = startProgram(['mcp', '--toolsets', 'migrate,agents']);

    expect(await finished).toBe(ExitCode.usage);
    expect(reporter.stderr).toContain('--toolsets agents is not a toolset');
  });

  it('never writes through the top-level reporter while serving', async () => {
    const { client, commandRun, finished, reporter } = await connect();
    const result = await runNestedLint(commandRun);

    expect(result.exitCode).toBe(ExitCode.success);
    expect(result.stdout).not.toBe('');
    await client.close();
    await finished;
    expect(reporter.stdout).toBe('');
    expect(reporter.stderr).toBe('');
  });
});
