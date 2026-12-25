import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type CallToolResult, Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { IBuildOutcome, IBuildRequest, IStainlexCore } from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { heartbeatIntervalMs, resultCharacterLimit } from '../constants/mcp-limits.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import { McpServerService } from './mcp-server.service.js';

/** What a fake pipeline does when a command calls it. */
type RunPipeline = (request: IBuildRequest) => Promise<IBuildOutcome>;

/** A pipeline method that hangs until it is released, and says when it started. */
interface IHangingRun {
  readonly run: RunPipeline;
  readonly started: Promise<void>;
  readonly release: () => void;
}

/** The protocol revisions a client may open with: today's `initialize`, or pinned to 2026-07-28. */
const protocolPins = [null, '2026-07-28'] as const;

/** A lint or build outcome with one finding, whose message is `message`. */
function createOutcome(message: string, isFailing: boolean): IBuildOutcome {
  return {
    diagnostics: [
      {
        code: 'Config/UndocumentedKey',
        severity: isFailing ? DiagnosticSeverity.error : DiagnosticSeverity.warning,
        message,
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: null,
      },
    ],
    writtenTargets: [],
    failedTargets: [],
    error: null,
    isFailing,
  };
}

const passingOutcome: IBuildOutcome = { ...createOutcome('', false), diagnostics: [] };

/** A pipeline method that hangs until `release`. */
function createHangingRun(): IHangingRun {
  const { promise: started, resolve: start } = Promise.withResolvers<void>();
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  return {
    started,
    release,
    run: async (): Promise<IBuildOutcome> => {
      start();
      await released;
      return passingOutcome;
    },
  };
}

/** The text of one content block of a result. */
function readText(result: CallToolResult, index = 0): string {
  const block = result.content[index];
  return block?.type === 'text' ? block.text : '';
}

describe('McpToolCallService, through a connected client', () => {
  let workspace: string;
  let client: Client;
  let finished: Promise<ExitCode>;
  let run: RunPipeline;
  let events: string[];
  let createdCores: number;

  /** A fake pipeline: `lint` and `build` call the spec's `run`, and its stops and kills are recorded. */
  function createCore(): IStainlexCore {
    const name = `core${String(createdCores)}`;
    createdCores += 1;
    return {
      ...uncalledWorkspaceWatchAndConformanceMethods,
      version: '9.9.9',
      build: (request) => run(request),
      lint: (request) => run(request),
      transformSpec: () => Promise.reject(new Error('This spec runs no spec --transformed.')),
      configSchema: { type: 'object' },
      stop: (): Promise<void> => {
        events.push(`${name}:stop`);
        return Promise.resolve();
      },
      kill: (): void => {
        events.push(`${name}:kill`);
      },
    };
  }

  /** A program over the fake pipelines. */
  function createProgram(reporter: CapturingReporter): CliProgramService {
    return new CliProgramService(
      createCore,
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    );
  }

  /** Starts `stainlex mcp --cwd <workspace>` with a connected client. */
  async function connect(args: readonly string[] = [], pin: string | null = null): Promise<void> {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    vi.spyOn(McpServerService.prototype, 'createTransport').mockReturnValue(serverSide);
    finished = createProgram(new CapturingReporter()).run(
      ['node', 'stainlex', 'mcp', '--cwd', workspace, ...args],
      tmpdir(),
    );
    client = new Client(
      { name: 'stainlex-spec', version: '0.0.0' },
      pin === null ? {} : { versionNegotiation: { mode: { pin } } },
    );
    await client.connect(clientSide);
  }

  /** Calls one tool. */
  function call(name: string, input: IMcpToolInput = {}): Promise<CallToolResult> {
    return client.callTool({ name, arguments: { ...input } });
  }

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'stainlex-mcp-call-spec-'));
    run = (): Promise<IBuildOutcome> => Promise.resolve(passingOutcome);
    events = [];
    createdCores = 0;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await client.close();
    expect(await finished).toBe(ExitCode.success);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(workspace, { recursive: true, force: true });
  });

  it.each(protocolPins)(
    'lists only read tools and read options at --allow read (pin %s)',
    async (pin) => {
      await connect([], pin);
      const { tools } = await client.listTools();

      expect(tools.map((tool) => tool.name)).toEqual([
        'lint',
        'schema',
        'spec',
        'explain',
        'diff',
        'migrate',
        'release_status',
        'workspace_status',
      ]);
      expect(tools[0]).toMatchObject({
        title: 'stainlex lint',
        annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
        inputSchema: { type: 'object', additionalProperties: false },
      });
      expect(Object.keys(tools[0]?.inputSchema.properties ?? {})).toEqual([
        'spec',
        'config',
        'failOn',
        'verbose',
      ]);
      expect(tools[0]).not.toHaveProperty('commandPath');
    },
  );

  it.each(protocolPins)(
    'returns the stdout bytes of the same command line (pin %s)',
    async (pin) => {
      const requests: IBuildRequest[] = [];
      run = (request): Promise<IBuildOutcome> => {
        requests.push(request);
        return Promise.resolve(createOutcome('a finding', false));
      };
      await connect([], pin);
      const result = await call('lint', { config: 'stainless.yml' });
      const reporter = new CapturingReporter();
      await createProgram(reporter).run(
        ['node', 'stainlex', 'lint', '--config', 'stainless.yml', '--format', 'json'],
        workspace,
      );

      expect(readText(result)).toBe(reporter.stdout);
      expect(reporter.stdout).toContain('a finding');
      expect(requests[0]).toEqual(requests[1]);
      expect(requests[0]).toMatchObject({
        startDirectory: workspace,
        configOverride: 'stainless.yml',
      });
    },
  );

  it('sets structuredContent and the exit code in _meta', async () => {
    await connect();
    const result = await call('lint');

    expect(result.structuredContent).toEqual(JSON.parse(readText(result)));
    expect(result._meta?.['stainlex/exitCode']).toBe(ExitCode.success);
    expect(result.isError).toBe(false);
  });

  it('sets isError on exit 1 and keeps the document', async () => {
    run = (): Promise<IBuildOutcome> => Promise.resolve(createOutcome('a failing finding', true));
    await connect();
    const result = await call('lint');

    expect(result.isError).toBe(true);
    expect(result._meta?.['stainlex/exitCode']).toBe(ExitCode.failed);
    expect(result.structuredContent).toMatchObject({ isFailing: true });
    expect(readText(result)).toContain('a failing finding');
  });

  it('returns a usage error as isError with exit 2', async () => {
    await connect();
    const result = await call('explain', { subject: 'Config/Nope' });

    expect(result.isError).toBe(true);
    expect(result._meta?.['stainlex/exitCode']).toBe(ExitCode.usage);
    expect(result.structuredContent).toBeUndefined();
    expect(readText(result)).toContain('error: Config/Nope is neither a diagnostic code nor');
  });

  it('returns a tool error for an unknown input field', async () => {
    await connect();
    const created = createdCores;
    const result = await call('lint', { bogus: true });

    expect(result.isError).toBe(true);
    expect(result._meta?.['stainlex/exitCode']).toBe(ExitCode.usage);
    expect(readText(result)).toBe(
      'error: lint has no input named bogus; its inputs are spec, config, failOn, verbose. (mcpToolInputInvalid)',
    );
    expect(createdCores).toBe(created);
  });

  it('refuses an option above the access level, naming the flag that serves it', async () => {
    await connect();
    const created = createdCores;

    expect(readText(await call('lint', { fix: true }))).toBe(
      'error: lint does not take fix at --allow read; restart the server with --allow write. (mcpToolInputInvalid)',
    );
    expect(readText(await call('diff', { base: 'HEAD', offline: false }))).toContain(
      'restart the server with --allow remote',
    );
    expect(readText(await call('lint', { watch: true }))).toContain(
      'lint has no input named watch',
    );
    expect(createdCores).toBe(created);
  });

  it('names the field and the fault of a value the schema refuses', async () => {
    await connect();

    expect(readText(await call('lint', { failOn: 'sometimes' }))).toBe(
      'error: failOn must be equal to one of the allowed values: never, note, warning, error, fatal. (mcpToolInputInvalid)',
    );
    expect(readText(await call('lint', { spec: 'openapi.yml' }))).toBe(
      'error: spec must be array. (mcpToolInputInvalid)',
    );
    expect(readText(await call('explain'))).toBe(
      "error: must have required property 'subject'. (mcpToolInputInvalid)",
    );
  });

  it.each(protocolPins)(
    'answers a hidden tool with -32602 naming the flag (pin %s)',
    async (pin) => {
      await connect([], pin);
      const refusals: ReadonlyArray<readonly [string, string]> = [
        ['build', 'restart the server with --allow write'],
        [
          'monitor_explain',
          'restart the server with --toolsets get-started,build-and-release,migrate,monitor',
        ],
        [
          'monitor_setup',
          'restart the server with --allow remote --toolsets get-started,build-and-release,migrate,monitor',
        ],
        ['monitor_run', 'monitor_run is not a stainlex tool'],
        ['mcp', 'mcp is not a stainlex tool'],
        ['nope', 'nope is not a stainlex tool'],
      ];
      for (const [name, message] of refusals) {
        await expect(call(name), name).rejects.toMatchObject({
          code: -32602,
          message: expect.stringContaining(message) as string,
        });
      }
    },
  );

  it('runs a second call only after the first ends', async () => {
    const first = createHangingRun();
    const runs: string[] = [];
    run = async (request): Promise<IBuildOutcome> => {
      runs.push(request.configOverride ?? '');
      return request.configOverride === 'first' ? first.run(request) : passingOutcome;
    };
    await connect();
    const firstCall = call('lint', { config: 'first' });
    await first.started;
    const secondCall = call('lint', { config: 'second' });
    await client.listTools();

    expect(runs).toEqual(['first']);
    first.release();
    await firstCall;
    await secondCall;
    expect(runs).toEqual(['first', 'second']);
  });

  it('never starts a queued call that was cancelled', async () => {
    const first = createHangingRun();
    const runs: string[] = [];
    run = async (request): Promise<IBuildOutcome> => {
      runs.push(request.configOverride ?? '');
      return request.configOverride === 'first' ? first.run(request) : passingOutcome;
    };
    await connect();
    const firstCall = call('lint', { config: 'first' });
    await first.started;
    const cancel = new AbortController();
    const cancelled = client.callTool(
      { name: 'lint', arguments: { config: 'cancelled' } },
      { signal: cancel.signal },
    );
    const refused = expect(cancelled).rejects.toThrow();
    await client.listTools();
    cancel.abort();
    await refused;
    const created = createdCores;
    const lastCall = call('lint', { config: 'last' });
    first.release();
    await firstCall;
    await lastCall;

    expect(runs).toEqual(['first', 'last']);
    expect(createdCores).toBe(created + 1);
  });

  it('starts no queued call once the session has ended', async () => {
    const first = createHangingRun();
    run = first.run;
    await connect(['--allow', 'write']);
    const firstCall = expect(call('lint')).rejects.toThrow();
    await first.started;
    const queuedCall = expect(call('workspace_init')).rejects.toThrow();
    await client.listTools();
    const created = createdCores;

    await client.close();
    first.release();
    await firstCall;
    await queuedCall;
    expect(await finished).toBe(ExitCode.success);
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });

    expect(createdCores).toBe(created);
  });

  it('gives a __proto__ input no effect: the SDK drops the key before the call sees it', async () => {
    const requests: IBuildRequest[] = [];
    run = (request): Promise<IBuildOutcome> => {
      requests.push(request);
      return Promise.resolve(passingOutcome);
    };
    await connect();
    const input = JSON.parse('{"__proto__":{"fix":true,"config":"other.yml"}}') as IMcpToolInput;
    const result = await client.callTool({ name: 'lint', arguments: input });

    expect(result.isError).toBe(false);
    expect(requests).toEqual([expect.objectContaining({ configOverride: null })]);
  });

  it('sends progress to a queued call', async () => {
    const first = createHangingRun();
    run = first.run;
    await connect();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const progress: string[] = [];
    const calls = ['running', 'queued'].map((name) =>
      client.callTool(
        { name: 'lint', arguments: {} },
        {
          onprogress: ({ progress: count, message }) => {
            progress.push(`${name} ${String(count)}: ${message ?? ''}`);
          },
        },
      ),
    );
    await first.started;
    await client.listTools();
    vi.advanceTimersByTime(heartbeatIntervalMs);
    await client.listTools();

    expect(progress).toEqual(['running 1: running', 'queued 1: queued']);
    vi.advanceTimersByTime(heartbeatIntervalMs);
    await client.listTools();
    expect(progress.slice(2)).toEqual(['running 2: running', 'queued 2: queued']);
    first.release();
    await Promise.all(calls);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a cancelled build stops only its own core and the next call succeeds', async () => {
    const build = createHangingRun();
    run = build.run;
    await connect(['--allow', 'write']);
    const cancel = new AbortController();
    const cancelled = client.callTool({ name: 'build', arguments: {} }, { signal: cancel.signal });
    const refused = expect(cancelled).rejects.toThrow();
    await build.started;
    const buildCore = `core${String(createdCores - 1)}`;
    cancel.abort();
    await refused;
    await vi.waitFor(() => {
      expect(events).toEqual([`${buildCore}:stop`]);
    });
    build.release();
    run = (): Promise<IBuildOutcome> => Promise.resolve(passingOutcome);

    expect((await call('lint')).isError).toBe(false);
    expect(events).not.toContain('core0:stop');
    expect(events.filter((event) => event.endsWith(':kill'))).toEqual([]);
  });

  it('answers the next call after an internal error', async () => {
    run = (): Promise<IBuildOutcome> => Promise.reject(new TypeError('a bug'));
    await connect();
    const broken = await call('lint');

    expect(broken.isError).toBe(true);
    expect(broken._meta?.['stainlex/exitCode']).toBe(ExitCode.internal);
    expect(readText(broken)).toContain('internal error: a bug');
    run = (): Promise<IBuildOutcome> => Promise.resolve(passingOutcome);
    expect((await call('lint')).isError).toBe(false);
  });

  describe('a result over the cap', () => {
    /** The private result folders in the spec's temporary directory. */
    const listFolders = (): string[] =>
      readdirSync(workspace).filter((name) => name.startsWith('stainlex-mcp'));

    beforeEach(() => {
      for (const name of ['TMPDIR', 'TMP', 'TEMP']) {
        vi.stubEnv(name, workspace);
      }
      run = (): Promise<IBuildOutcome> =>
        Promise.resolve(createOutcome('x'.repeat(resultCharacterLimit), true));
    });

    it('writes a result over the cap to a content-addressed file and names it', async () => {
      await connect();
      const result = await call('lint');
      const [folder = ''] = listFolders();
      const directory = join(workspace, folder);
      const [fileName = ''] = readdirSync(directory);
      const text = readFileSync(join(directory, fileName), 'utf8');

      expect(fileName).toBe(`${createHash('sha256').update(text).digest('hex')}.json`);
      expect(JSON.parse(text)).toMatchObject({ isFailing: true });
      expect(readText(result)).toContain(join(directory, fileName));
      expect(readText(result)).toContain('schemaVersion, isFailing, diagnostics');
      expect(readText(result).length).toBeLessThan(1000);
      expect(result.structuredContent).toBeUndefined();
      expect(result.isError).toBe(true);

      expect(readText(await call('lint'))).toBe(readText(result));
      expect(listFolders()).toEqual([folder]);
      expect(readdirSync(directory)).toEqual([fileName]);
    });

    it('removes the folder when the session ends, and a call that ends later makes none', async () => {
      await connect();
      await call('lint');
      expect(listFolders()).toHaveLength(1);
      const late = createHangingRun();
      run = async (request): Promise<IBuildOutcome> => {
        await late.run(request);
        return createOutcome('x'.repeat(resultCharacterLimit), true);
      };
      const lateCall = expect(call('lint')).rejects.toThrow();
      await late.started;

      await client.close();
      await vi.waitFor(() => {
        expect(listFolders()).toEqual([]);
      });
      late.release();
      await lateCall;
      expect(await finished).toBe(ExitCode.success);
      expect(listFolders()).toEqual([]);
    });
  });

  it('says a failed call ran offline, and how to run it online', async () => {
    run = (): Promise<IBuildOutcome> => Promise.resolve(createOutcome('no cached toolchain', true));
    await connect(['--allow', 'write']);
    const result = await call('build');

    expect(result.structuredContent).toMatchObject({ isFailing: true });
    expect(readText(result, 1)).toBe(
      'This call ran with --offline, because the server runs at --allow write. If it failed for want of a toolchain, restart the server with --allow remote, or run stainlex build once yourself.',
    );
    expect((await call('lint')).content).toHaveLength(1);
  });
});
