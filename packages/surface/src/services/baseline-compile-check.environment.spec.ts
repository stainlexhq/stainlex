import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProcessRunner,
  pyrightGoldenToolchainVersion,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  pythonBaselineCheckCommands,
  pythonBaselineTests,
} from '../constants/baseline-test-layouts.constant.js';
import type { IBaselineCheckRequest } from '../interfaces/i-baseline-check-request.js';
import type { ICheckEnvironment } from '../interfaces/i-check-environment.js';
import type { IPyrightDiagnostic } from '../interfaces/i-pyright-report.js';
import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import { writeTextFiles } from './baseline-check.spec-support.js';
import { BaselineCompileCheckService } from './baseline-compile-check.service.js';
import { parsePyrightCheckFailures } from './parse-pyright-check-failures.js';

const environment: ICheckEnvironment = {
  pythonInterpreter: '/cache/venv/bin/python',
  pyright: '/cache/pyright/index.js',
};

const pythonReader: ISurfaceReader = {
  target: 'python',
  baselineTests: pythonBaselineTests,
  read: () => Promise.reject(new Error('Not used by this spec.')),
  parseCheckFailures: parsePyrightCheckFailures,
};

/** One pyright error report line for a file, in pyright's JSON shape. */
function pyrightError(file: string, name: string): IPyrightDiagnostic {
  return {
    file,
    severity: 'error',
    message: `Cannot access attribute "${name}" for class "Client"`,
    rule: 'reportAttributeAccessIssue',
  };
}

/**
 * Stands in for the processes of a Python baseline check: the environment's Python prints the
 * packages it is told to import that are in `missingPackages`, and pyright prints `report`.
 */
class FakePythonCheckRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  private checkRuns = 0;

  /**
   * @param missingPackages - the packages the environment's Python cannot import.
   * @param report - the diagnostics pyright prints for the head output.
   */
  constructor(
    private readonly missingPackages: readonly string[],
    private readonly report: readonly IPyrightDiagnostic[],
  ) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const isImportProgram = request.command === environment.pythonInterpreter;
    const isCheck = !isImportProgram && !request.args.includes('--version');
    // Only the first check, over the new output, fails: the baseline's own run is clean.
    const report = isCheck && this.checkRuns++ === 0 ? this.report : [];
    const output = isImportProgram
      ? this.missingPackages.join('\n')
      : request.args.includes('--version')
        ? `pyright ${pyrightGoldenToolchainVersion}`
        : JSON.stringify({
            generalDiagnostics: report.map((diagnostic) => ({
              ...diagnostic,
              file: join(request.cwd, diagnostic.file ?? '').replaceAll('\\', '/'),
            })),
          });
    return Promise.resolve({
      exitCode: isCheck && report.length > 0 ? 1 : 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: output,
      stderr: '',
      output,
      outputHead: output,
      outputChars: output.length,
      isOutputCut: false,
    });
  }
}

describe('BaselineCompileCheckService on a Python check environment (M18 tasks 1352, 1354)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-baseline-environment-spec-'));
  const newOutputDirectory = join(root, 'new');
  const baselineDirectory = join(root, 'base');

  beforeAll(() => {
    writeTextFiles(newOutputDirectory, { 'src/client.py': '' });
    writeTextFiles(baselineDirectory, {
      'tests/test_client.py': '',
      'tests/api_resources/test_messages.py': '',
    });
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Runs the check over the spec's directories with a fake runner. */
  async function check(
    runner: FakePythonCheckRunner,
  ): Promise<ReturnType<DiagnosticCollector['list']>> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const request: IBaselineCheckRequest = {
      newOutputDirectory,
      target: 'python',
      reader: pythonReader,
      buildConfigFiles: null,
      baseConfigFiles: null,
      checkCommands: pythonBaselineCheckCommands,
      checkEnvironment: environment,
    };
    const service = new BaselineCompileCheckService(
      new GitRepositoryService(runner, 'git'),
      runner,
      {
        resolve: (kind): string =>
          kind === ToolchainKind.pyright ? '/usr/bin/pyright' : process.execPath,
      },
      { timeoutMs: 1000, outputLimitChars: 100_000 },
    );
    await service.checkDirectory(request, baselineDirectory, collector);
    return collector.list();
  }

  it('raises one error for a missing pytest', async () => {
    const runner = new FakePythonCheckRunner(['pytest'], [pyrightError('x', 'a')]);

    const diagnostics = await check(runner);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.code).toBe('Toolchain/TestDependencyMissing');
    expect(diagnostics[0]?.severity).toBe(DiagnosticSeverity.error);
    expect(diagnostics[0]?.message).toContain('`pytest`');
    expect(runner.requests).toHaveLength(1);
    expect(runner.requests[0]?.args.slice(-3)).toEqual(['pytest', 'respx', 'pytest_asyncio']);
  });

  it('raises one error per missing package and runs no pyright', async () => {
    const runner = new FakePythonCheckRunner(['respx', 'pytest_asyncio'], []);

    const diagnostics = await check(runner);

    expect(diagnostics.map(({ message }) => /`(\w+)`/u.exec(message)?.[1])).toEqual([
      'respx',
      'pytest_asyncio',
    ]);
    expect(runner.requests.every(({ command }) => command === environment.pythonInterpreter)).toBe(
      true,
    );
  });

  it('groups failures per file', async () => {
    const testFile = 'tests/test_client.py';
    const resourceFile = 'tests/api_resources/test_messages.py';
    const runner = new FakePythonCheckRunner(
      [],
      [
        pyrightError(testFile, 'one'),
        pyrightError(testFile, 'two'),
        pyrightError(resourceFile, 'three'),
      ],
    );

    const diagnostics = await check(runner);

    expect(diagnostics.map(({ code }) => code)).toEqual([
      'Breaking/BaselineTestFailed',
      'Breaking/BaselineTestFailed',
    ]);
    expect(diagnostics[0]?.message).toContain(
      'tests/api_resources/test_messages.py (symbol three)',
    );
    expect(diagnostics[1]?.message).toContain('tests/test_client.py no longer type-checks');
    expect(diagnostics[1]?.message).toContain('(2 errors)');
    expect(diagnostics[1]?.message).toContain('(symbol one)');
    expect(diagnostics[1]?.message).toContain('(symbol two)');
  });

  it('runs pyright from the environment, not from PATH', async () => {
    const runner = new FakePythonCheckRunner([], []);

    await check(runner);

    const pyrightRuns = runner.requests.filter(
      ({ command }) => command !== environment.pythonInterpreter,
    );
    expect(pyrightRuns.length).toBeGreaterThan(0);
    for (const { command, args } of pyrightRuns) {
      expect(command).toBe(process.execPath);
      expect(args).toContain(environment.pyright);
      expect(args.slice(-2)).toEqual(['--pythonpath', environment.pythonInterpreter]);
    }
  });
});
