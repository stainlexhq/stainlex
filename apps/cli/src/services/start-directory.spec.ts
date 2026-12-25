import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chdir, cwd } from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  createStainlexCore,
  type IConformanceRequest,
  type IDiffRequest,
  type IStainlexCore,
} from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ICommandLineResult } from '../interfaces/i-command-line-result.js';
import type { IMigrateJsonReport } from '../interfaces/i-migrate-json-report.js';
import { convertToStainlessLayout } from '../../../../test/support/stainless-layout-of-acme.mts';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { CommandRegistrationService } from './command-registration.service.js';
import { ExitCodeService } from './exit-code.service.js';
import { runGit } from './mcp-workspace.spec-support.js';

const runtime = vi.hoisted(() => ({ directory: '' }));

vi.mock('@stainlex/monitor-runners', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get monitorRuntimeDirectory(): string {
    return runtime.directory;
  },
}));

const runscopeTests = fileURLToPath(
  new URL('../../../../test/fixtures/runscope/auth-chain-bucket/tests.json', import.meta.url),
);

/** The acme project: a config, a spec and its workspace file. */
const acmeProject = fileURLToPath(new URL('../../../../test/fixtures/acme/m0/', import.meta.url));

const checkFile = [
  'name: ping',
  'every: 5m',
  'steps:',
  '  - name: get',
  '    request: { method: GET, url: https://api.acme.example/ping }',
  '    assert: [{ status: 200 }]',
  '',
].join('\n');

/**
 * Every command reads and writes relative to the directory it was started for, as `stainlex mcp --cwd` starts one,
 * never to the directory the process was launched in (M11 lane C, finding I-2).
 */
describe('a nested run with a start directory other than the launch directory', () => {
  let root: string;
  let start: string;
  let launch: string;
  let previousDirectory: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-start-directory-'));
    start = join(root, 'start');
    launch = join(root, 'launch');
    mkdirSync(start);
    mkdirSync(launch);
    runtime.directory = join(root, 'runtime');
    mkdirSync(join(runtime.directory, 'aws-lambda'), { recursive: true });
    writeFileSync(join(runtime.directory, 'aws-lambda', 'index.mjs'), 'export {};\n');
    previousDirectory = cwd();
    chdir(launch);
  });

  afterEach(() => {
    chdir(previousDirectory);
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  /**
   * Runs one command line as a tool call runs it: nested, with `start` as its directory.
   *
   * @param args - the arguments after `stainlex`.
   * @param overrides - the pipeline methods the spec replaces.
   */
  async function runNested(
    args: readonly string[],
    overrides: Partial<IStainlexCore> = {},
  ): Promise<ICommandLineResult> {
    const register = vi.spyOn(CommandRegistrationService.prototype, 'register');
    const program = new CliProgramService(
      (startDirectory) => ({
        ...createStainlexCore({
          clock: { now: () => new Date(0) },
          random: { nextFloat: () => 0.5 },
          startDirectory,
        }),
        ...overrides,
      }),
      new CapturingReporter(),
      new ExitCodeService(),
      new FakeHostProcess(),
    );
    await program.run(['node', 'stainlex', 'schema'], launch);
    const commandRun = register.mock.calls[0]?.[1];
    if (commandRun === undefined) {
      throw new Error('The outer run registered no commands.');
    }
    return commandRun.runCommandLine({
      arguments: args,
      startDirectory: start,
      cancelSignal: new AbortController().signal,
    });
  }

  function writeStart(path: string, text: string): void {
    mkdirSync(join(start, path, '..'), { recursive: true });
    writeFileSync(join(start, path), text);
  }

  function listStart(path: string): string[] {
    return existsSync(join(start, path)) ? readdirSync(join(start, path)) : [];
  }

  it('monitor explain reads its report there', async () => {
    writeStart('report.json', '{}');

    const { stderr } = await runNested(['monitor', 'explain', 'report.json']);

    expect(stderr).toContain('report.json');
    expect(stderr).toContain('must have required property');
  });

  it('monitor init reads the checks and writes the workflow there, naming no directory of this machine', async () => {
    writeStart('checks/ping.yml', checkFile);

    const result = await runNested(['monitor', 'init', '--target', 'github', '--dir', 'checks']);

    expect(result.stderr).toBe('');
    const [workflow = ''] = listStart('.github/workflows');
    const text = readFileSync(join(start, '.github/workflows', workflow), 'utf8');
    expect(text).not.toContain(root);
    expect(readdirSync(launch)).toEqual([]);
  });

  it('monitor bundle reads the checks and writes the bundle there', async () => {
    writeStart('checks/ping.yml', checkFile);

    const result = await runNested([
      'monitor',
      'bundle',
      '--target',
      'aws-lambda',
      '--dir',
      'checks',
      '--out',
      'bundle',
      '--format=json',
    ]);

    expect(result.stdout).toContain('"bundle/bundle-summary.json"');
    expect(listStart('bundle')).toContain('bundle-summary.json');
    expect(readdirSync(launch)).toEqual([]);
  });

  it('monitor bundle refuses an occupied --out there', async () => {
    writeStart('checks/ping.yml', checkFile);
    writeStart('bundle/kept.txt', 'kept');

    const result = await runNested([
      'monitor',
      'bundle',
      '--target',
      'aws-lambda',
      '--dir',
      'checks',
      '--out',
      'bundle',
      '--format=json',
    ]);

    expect(result.stdout).toContain('Monitor/ImportTargetExists');
    expect(listStart('bundle')).toEqual(['kept.txt']);
  });

  it('monitor import runscope reads the exports and writes the checks there', async () => {
    writeStart('export/tests.json', readFileSync(runscopeTests, 'utf8'));

    const result = await runNested([
      'monitor',
      'import',
      'runscope',
      'export/tests.json',
      '--out',
      'imported',
    ]);

    expect(result.stdout).toContain('imported/');
    expect(listStart('imported')).not.toEqual([]);
    expect(readdirSync(launch)).toEqual([]);
  });

  it('monitor generate writes the checks there', async () => {
    const fixture = fileURLToPath(
      new URL('../../../../test/fixtures/monitor/cards/', import.meta.url),
    );
    for (const name of ['openapi.yml', 'stainlex.yml']) {
      writeStart(name, readFileSync(join(fixture, name), 'utf8'));
    }

    const result = await runNested(['monitor', 'generate', '--out', 'generated']);

    expect(result.stderr).toBe('');
    expect(listStart('generated')).not.toEqual([]);
    expect(readdirSync(launch)).toEqual([]);
  });

  it('monitor run keeps its state, report and history there, and monitor dashboard reads and writes there', async () => {
    writeStart(
      'checks/ping.yml',
      checkFile.replace('https://api.acme.example', 'http://127.0.0.1:9'),
    );

    await runNested([
      'monitor',
      'run',
      '--dir=checks',
      '--state=state/state.json',
      '--report-file=reports/run.html',
      '--history=history',
      '--no-notify',
    ]);
    await runNested(['monitor', 'dashboard', '--history=history', '--out=site']);

    expect(listStart('state')).toEqual(['state.json']);
    expect(listStart('reports')).toEqual(['run.html']);
    expect(listStart('history')).not.toEqual([]);
    expect(listStart('site')).toContain('index.html');
    expect(readdirSync(launch)).toEqual([]);
  });

  it('diff --sdk-repo and conformance --runtime name paths there', async () => {
    const diffRequests: IDiffRequest[] = [];
    const conformanceRequests: IConformanceRequest[] = [];
    const overrides: Partial<IStainlexCore> = {
      diff: (request) => {
        diffRequests.push(request);
        return Promise.reject(new Error('stop here'));
      },
      runConformance: (request) => {
        conformanceRequests.push(request);
        return Promise.reject(new Error('stop here'));
      },
    };

    await runNested(['diff', 'HEAD', '--sdk-repo', '../sdk'], overrides);
    await runNested(['conformance', '--target', 'go', '--runtime', 'bin/node'], overrides);

    expect(diffRequests.map(({ sdkRepository }) => sdkRepository)).toEqual([join(root, 'sdk')]);
    expect(conformanceRequests.map(({ runtime: path }) => path)).toEqual([join(start, 'bin/node')]);
  });

  /** The acme project, as Stainless lays one out, committed. */
  function writeStainlessProject(): void {
    cpSync(acmeProject, start, { recursive: true });
    convertToStainlessLayout(start);
    runGit(start, ['init', '-b', 'main']);
    runGit(start, ['add', '-A']);
    runGit(start, ['commit', '-m', 'chore: base']);
  }

  it('init reads its spec and writes a guessed project there', async () => {
    writeStart('specs/api.yml', readFileSync(join(acmeProject, 'openapi.yml'), 'utf8'));

    const result = await runNested(['init', '--spec', 'specs/api.yml', '--format=json']);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(listStart('.')).toContain('stainlex.yml');
    expect(listStart('.stainlex')).toEqual(['.gitignore', 'workspace.json']);
    expect(readdirSync(launch)).toEqual([]);
  });

  it.each([
    ['init', ['init']],
    ['migrate --write', ['migrate', '--write', '--out', 'reports']],
  ])('%s imports a project there, and its undo runs there', async (_name, args) => {
    writeStainlessProject();

    const result = await runNested([...args, '--format=json']);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(listStart('.')).toContain('stainlex.yml');
    expect(listStart('.')).not.toContain('stainless.yml');
    expect(listStart('.stainlex')).toEqual(['.gitignore', 'workspace.json']);
    expect(listStart('reports').length).toBe(args.includes('--out') ? 2 : 0);
    const { import: summary } = JSON.parse(result.stdout) as Pick<IMigrateJsonReport, 'import'>;
    expect(resolve(summary?.undo?.directory ?? '')).toBe(start);
    expect(readdirSync(launch)).toEqual([]);
  });

  it('migrate previews the import there and changes nothing', async () => {
    writeStainlessProject();
    const before = listStart('.');

    const result = await runNested(['migrate', '--format=json']);

    expect(result.stdout).toContain('"stainlex.yml"');
    expect(listStart('.')).toEqual(before);
    expect(readdirSync(launch)).toEqual([]);
  });

  it.each([
    ['init', ['init', '--allow-dirty']],
    ['migrate --write', ['migrate', '--write', '--allow-dirty']],
  ])('%s --allow-dirty keeps its backup there', async (_name, args) => {
    writeStainlessProject();
    const text = `${readFileSync(join(start, 'stainless.yml'), 'utf8')}# not committed\n`;
    writeStart('stainless.yml', text);

    const result = await runNested(args);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(readFileSync(join(start, '.stainlex/backup/stainless.yml'), 'utf8')).toBe(text);
    expect(readdirSync(launch)).toEqual([]);
  });
});
