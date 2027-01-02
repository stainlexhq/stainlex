import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cliResultSchemaVersion,
  createStainlexCore,
  type IBuildOutcome,
  type IStainlexCore,
} from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';
import { afterAll, describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IJsonReport } from '../interfaces/i-json-report.js';
import { resultSchema } from '../schemas/result.schema.js';
import { workspaceStatusSchema } from '../schemas/workspace-status.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** One CLI run: its exit code and what it printed. */
interface IWorkspaceCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-workspace-'));
let counter = 0;

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

/**
 * A fresh directory holding the given files.
 *
 * @param files - POSIX paths relative to the directory, mapped to their contents.
 */
function createDirectory(files: Readonly<Record<string, string>>): string {
  counter += 1;
  const directory = join(temporaryRoot, `run-${counter}`);
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(directory, ...relativePath.split('/'));
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content);
  }
  return directory;
}

/**
 * Runs one command line.
 *
 * @param directory - where it runs.
 * @param args - the arguments after `stainlex`.
 * @param stainlexCore - the pipeline; the real one by default.
 * @param hostProcess - where signals arrive.
 */
async function runCli(
  directory: string,
  args: readonly string[],
  stainlexCore: IStainlexCore = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  }),
  hostProcess = new FakeHostProcess(),
): Promise<IWorkspaceCliRun> {
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    hostProcess,
  ).run(['node', 'stainlex', ...args], directory);
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

describe('stainlex workspace', () => {
  it('workspace init writes .stainlex/workspace.json with ../openapi.yml and the output path', async () => {
    const directory = createDirectory({ 'openapi.yml': 'openapi: 3.1.0\n', 'stainlex.yml': '' });

    const run = await runCli(directory, [
      'workspace',
      'init',
      '--output-path',
      'typescript=sdks/typescript',
    ]);

    expect(run).toMatchObject({ exitCode: ExitCode.success, stderr: '' });
    expect(JSON.parse(readFileSync(join(directory, '.stainlex/workspace.json'), 'utf8'))).toEqual({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainlex.yml',
      targets: { typescript: { output_path: '../sdks/typescript' } },
    });
    expect(run.stdout).toBe(
      [
        'Wrote .stainlex/workspace.json.',
        'Workspace file: .stainlex/workspace.json',
        'Config: stainlex.yml',
        'Specs: openapi.yml',
        'Targets: typescript -> sdks/typescript',
        'Generator version: not pinned',
        '',
      ].join('\n'),
    );
  });

  it('workspace init takes --spec and --config placed after it, relative to the current directory', async () => {
    const directory = createDirectory({ 'api/spec.yml': '', 'conf/stainlex.yml': '' });

    const run = await runCli(directory, [
      'workspace',
      'init',
      '--spec',
      'api/spec.yml',
      '--config',
      'conf/stainlex.yml',
    ]);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(JSON.parse(readFileSync(join(directory, '.stainlex/workspace.json'), 'utf8'))).toEqual({
      openapi_spec: '../api/spec.yml',
      stainless_config: '../conf/stainlex.yml',
    });
  });

  it('workspace init over an existing file exits 2 and leaves it byte-identical', async () => {
    const existing = '{ "openapi_spec":"../mine.yml" }\r\n';
    const directory = createDirectory({
      'stainlex.yml': '',
      '.stainlex/workspace.json': existing,
    });

    const run = await runCli(directory, ['workspace', 'init', '--output-path', 'typescript=out']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stdout).toBe('');
    expect(run.stderr).toBe(
      'error: A workspace file already exists at .stainlex/workspace.json, and workspace init never overwrites one. Edit it, or delete it and run workspace init again.\n',
    );
    expect(readFileSync(join(directory, '.stainlex/workspace.json'), 'utf8')).toBe(existing);
  });

  it.each([
    [['--spec', 'a.yml', '--spec', 'b.yml']],
    [['--output-path', 'typescript']],
    [['--output-path', '=out']],
    [['--output-path', 'typescript=']],
    [['--output-path', 'typescript=a', '--output-path', 'typescript=b']],
  ])('workspace init %j is invalid usage and writes nothing', async (flags) => {
    const directory = createDirectory({ 'stainlex.yml': '' });

    const run = await runCli(directory, ['workspace', 'init', ...flags]);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).not.toBe('');
    expect(() => readFileSync(join(directory, '.stainlex/workspace.json'))).toThrow();
  });

  it('workspace status --format json lists the config, specs and targets', async () => {
    counter += 1;
    const directory = join(temporaryRoot, `run-${counter}`);
    cpSync(fixtureDirectory, directory, { recursive: true });

    const run = await runCli(directory, ['workspace', 'status', '--format', 'json']);

    expect(run).toMatchObject({ exitCode: ExitCode.success, stderr: '' });
    const report: unknown = JSON.parse(run.stdout);
    expect(report).toEqual({
      schemaVersion: cliResultSchemaVersion,
      workspaceFile: '.stainlex/workspace.json',
      config: 'stainlex.yml',
      specs: ['openapi.yml'],
      targets: [{ target: 'typescript', outputPath: 'out/typescript' }],
      generatorVersion: null,
      diagnostics: [],
    });
    const validate = new Ajv().compile(workspaceStatusSchema);
    expect(validate(report)).toBe(true);
    expect(new Ajv().compile(resultSchema)(report)).toBe(true);
    expect(run.stdout.endsWith('}\n')).toBe(true);
  });

  it('workspace status prints what discovery found about the workspace file: pretty on stderr, JSON in diagnostics', async () => {
    const workspaceText = '{"stainless_config": "../stainlex.yml"}';
    const directory = createDirectory({
      'stainlex.yml': '',
      '.stainlex/workspace.json': workspaceText,
      '.stainless/workspace.json': workspaceText,
    });

    const pretty = await runCli(directory, ['workspace', 'status']);
    const json = await runCli(directory, ['workspace', 'status', '--format', 'json']);

    expect(pretty.exitCode).toBe(ExitCode.success);
    expect(pretty.stdout).toContain('Workspace file: .stainlex/workspace.json\n');
    expect(pretty.stderr.startsWith('error Migration/LeftoverStainlessFile\n')).toBe(true);
    expect(json).toMatchObject({ exitCode: ExitCode.success, stderr: '' });
    const report: unknown = JSON.parse(json.stdout);
    expect(report).toMatchObject({
      workspaceFile: '.stainlex/workspace.json',
      diagnostics: [{ code: 'Migration/LeftoverStainlessFile', severity: 'error' }],
    });
    expect(new Ajv().compile(workspaceStatusSchema)(report)).toBe(true);
  });

  it.each([
    [['--config', 'missing.yml'], 'error: No config file at missing.yml.'],
    [['--spec', 'missing.yml'], 'error: No OpenAPI spec at missing.yml'],
  ])(
    'workspace init %j names the missing file relative to the current directory and exits 2',
    async (flags, message) => {
      const directory = createDirectory({ 'stainlex.yml': '' });

      const run = await runCli(directory, ['workspace', 'init', ...flags]);

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(run.stderr.startsWith(message)).toBe(true);
      expect(() => readFileSync(join(directory, '.stainlex/workspace.json'))).toThrow();
    },
  );

  it('workspace status names a missing config relative to the current directory and exits 2', async () => {
    const directory = createDirectory({ 'openapi.yml': '' });

    const run = await runCli(directory, ['workspace', 'status']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('No config file at ./.');
  });
});

describe('stainlex lint --watch', () => {
  const failingOutcome: IBuildOutcome = {
    diagnostics: [
      {
        code: 'UserGeneratedFatalError',
        severity: DiagnosticSeverity.fatal,
        message: 'The config is not well-formed YAML.',
        location: { spec: null, config: null, surface: null },
        target: null,
        fix: null,
      },
    ],
    writtenTargets: [],
    failedTargets: [],
    error: null,
    isFailing: true,
  };
  const passingOutcome: IBuildOutcome = { ...failingOutcome, diagnostics: [], isFailing: false };

  /**
   * A pipeline whose watch reports a broken run, a fault and a fixed run, then waits to be stopped.
   */
  function createWatchingCore(watchCalls: AbortSignal[], fixFlags: boolean[] = []): IStainlexCore {
    const unused = (): never => {
      throw new Error('not called by lint --watch');
    };
    return {
      version: '9.9.9',
      configSchema: {},
      build: unused,
      lint: unused,
      transformSpec: unused,
      init: unused,
      initWorkspace: unused,
      describeWorkspace: unused,
      fixLint: unused,
      runConformance: unused,
      diff: unused,
      migrate: unused,
      describeConfigKey: unused,
      adopt: unused,
      resumeAdoption: unused,
      rollBackAdoption: unused,
      releaseStatus: unused,
      preview: unused,
      watchPreview: unused,
      serveDocs: unused,
      monitor: uncalledWorkspaceWatchAndConformanceMethods.monitor,
      postman: uncalledWorkspaceWatchAndConformanceMethods.postman,
      loadStatus: uncalledWorkspaceWatchAndConformanceMethods.loadStatus,
      watchLint: async (_request, onOutcome, onFault, signal): Promise<void> => {
        watchCalls.push(signal);
        fixFlags.push(false);
        onOutcome(failingOutcome);
        onFault(new Error('a stainlex bug'));
        onOutcome(passingOutcome);
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve());
        });
      },
      watchFixLint: async (_request, onOutcome, onFault, signal): Promise<void> => {
        watchCalls.push(signal);
        fixFlags.push(true);
        onOutcome(failingOutcome);
        onFault(new Error('a stainlex bug'));
        onOutcome(passingOutcome);
        await new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => resolve());
        });
      },
      stop: () => Promise.resolve(),
      kill: () => undefined,
    };
  }

  it('reports every run and fault, keeps watching, and exits 130 on SIGINT', async () => {
    const watchCalls: AbortSignal[] = [];
    const hostProcess = new FakeHostProcess();

    const running = runCli(
      '/work',
      ['lint', '--watch'],
      createWatchingCore(watchCalls),
      hostProcess,
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(watchCalls).toHaveLength(1);
    expect(watchCalls[0]?.aborted).toBe(false);
    hostProcess.emit('SIGINT');
    const run = await running;

    expect(run.exitCode).toBe(ExitCode.interrupted);
    expect(watchCalls[0]?.aborted).toBe(true);
    expect(run.stdout).toBe(
      [
        'fatal UserGeneratedFatalError',
        '  The config is not well-formed YAML.',
        '1 diagnostic(s); the run failed.',
        '0 diagnostic(s); the run succeeded.',
        '',
      ].join('\n'),
    );
    expect(run.stderr).toBe(
      'internal error: a stainlex bug\nRun again with --debug for the stack trace.\n',
    );
    expect(hostProcess.listenerCount('SIGINT')).toBe(0);
  });

  it('lint --watch --format jsonl prints one parseable result per run, faults on stderr', async () => {
    const hostProcess = new FakeHostProcess();

    const running = runCli(
      '/work',
      ['lint', '--watch', '--format', 'jsonl'],
      createWatchingCore([]),
      hostProcess,
    );
    await new Promise((resolve) => setImmediate(resolve));
    hostProcess.emit('SIGINT');
    const run = await running;

    const lines = run.stdout.split('\n');
    expect(lines.pop()).toBe('');
    expect(lines).toHaveLength(2);
    const results = lines.map((line) => JSON.parse(line) as IJsonReport);
    expect(results.map((result) => result.isFailing)).toEqual([true, false]);
    expect(results.map((result) => result.schemaVersion)).toEqual([9, 9]);
    expect(results[0]?.diagnostics).toHaveLength(1);
    expect(run.stderr).toBe(
      'internal error: a stainlex bug\nRun again with --debug for the stack trace.\n',
    );
    expect(run.exitCode).toBe(ExitCode.interrupted);
  });

  it.each([
    ['--watch alone', ['lint', '--watch', '--format', 'jsonl'], false],
    ['--watch --fix', ['lint', '--watch', '--fix', '--format', 'jsonl'], true],
  ])('%s tells the watch whether every run fixes the config', async (_name, args, expected) => {
    const fixFlags: boolean[] = [];
    const hostProcess = new FakeHostProcess();

    const running = runCli('/work', args, createWatchingCore([], fixFlags), hostProcess);
    await new Promise((resolve) => setImmediate(resolve));
    hostProcess.emit('SIGINT');
    const run = await running;

    expect(fixFlags).toEqual([expected]);
    expect(run.stdout.split('\n').filter((line) => line !== '')).toHaveLength(2);
  });

  it('lint --fix runs the fixing lint, which lint alone never does, and prints its outcome', async () => {
    const core: IStainlexCore = {
      ...createWatchingCore([]),
      fixLint: () => Promise.resolve(passingOutcome),
    };

    const run = await runCli('/work', ['lint', '--fix'], core);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toBe('0 diagnostic(s); the run succeeded.\n');
  });

  it('lint --watch --format json is invalid usage and names jsonl', async () => {
    const watchCalls: AbortSignal[] = [];

    const run = await runCli(
      '/work',
      ['lint', '--watch', '--format', 'json'],
      createWatchingCore(watchCalls),
    );

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('--format jsonl');
    expect(watchCalls).toEqual([]);
  });

  it.each([[['lint']], [['build']], [['spec', '--transformed']]])(
    '--format jsonl is invalid usage outside lint --watch: %j',
    async (args) => {
      const watchCalls: AbortSignal[] = [];

      const run = await runCli(
        '/work',
        [...args, '--format', 'jsonl'],
        createWatchingCore(watchCalls),
      );

      expect(run.exitCode).toBe(ExitCode.usage);
      expect(run.stderr).toContain('lint --watch, preview --watch and monitor daemon only');
      expect(watchCalls).toEqual([]);
    },
  );
});
