import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import {
  auditedContractRows,
  ConformanceBuildVariantUnknownException,
  ConformanceDriverMissingException,
  ConformanceRuntimeInvalidException,
  ContractRow,
  defaultConformanceDirectories,
  EnvService,
  type IConformanceReport,
  type IConformanceRequest,
  type IScenarioResult,
  type IStainlexCore,
  ScenarioInvalidException,
  ScenarioOutcomeKind,
  ScenarioPatternUnmatchedException,
} from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toCacheConformanceDirectories } from '../constants/conformance-directories.constant.js';
import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex conformance` run: its exit code, what it printed and what the pipeline was asked. */
interface IConformanceCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
  requests: IConformanceRequest[];
}

/** Fails a spec loudly when a command other than `conformance` and `schema` reaches the pipeline. */
function failUncalled(): never {
  throw new Error('This spec expects only conformance and schema to run.');
}

/**
 * A passing result in a row.
 *
 * @param row - the contract row.
 * @param id - the scenario id.
 */
function createPassedResult(row: ContractRow, id: string): IScenarioResult {
  return { id, fixture: 'basic', row, outcome: ScenarioOutcomeKind.pass, failures: [] };
}

/** A run that passed every scenario of every audited row. */
const passingReport: IConformanceReport = {
  target: 'typescript',
  runtime: null,
  results: auditedContractRows.map((row) => createPassedResult(row, `${row}-1`)),
  uncoveredRows: [],
  exceptedRows: [],
  isFailing: false,
};

/** A run with one passing and one failing scenario. */
const failingReport: IConformanceReport = {
  target: 'typescript',
  runtime: null,
  results: [
    createPassedResult(ContractRow.retries, 'backoff'),
    {
      id: 'not-found',
      fixture: 'basic',
      row: ContractRow.errors,
      outcome: ScenarioOutcomeKind.fail,
      failures: ['the status was 500, expected 404', 'no error class was thrown'],
    },
  ],
  uncoveredRows: [],
  exceptedRows: [],
  isFailing: true,
};

/** An unfiltered run where every scenario passed but no scenario covers `webhooks`. */
const uncoveredReport: IConformanceReport = {
  target: 'typescript',
  runtime: null,
  results: auditedContractRows
    .filter((row) => row !== ContractRow.webhooks)
    .map((row) => createPassedResult(row, `${row}-1`)),
  uncoveredRows: [ContractRow.webhooks],
  exceptedRows: [],
  isFailing: true,
};

/**
 * Runs one command line against a fake pipeline whose `runConformance` answers with `answer`.
 *
 * @param args - the arguments after `stainlex`.
 * @param answer - what `runConformance` returns, or the error it rejects with.
 */
async function runCli(
  args: readonly string[],
  answer: IConformanceReport | Error = passingReport,
): Promise<IConformanceCliRun> {
  const requests: IConformanceRequest[] = [];
  const stainlexCore: IStainlexCore = {
    version: '9.9.9',
    build: failUncalled,
    lint: failUncalled,
    transformSpec: failUncalled,
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...uncalledWorkspaceWatchAndConformanceMethods,
    runConformance: (request) => {
      requests.push(request);
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], '/work');
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr, requests };
}

describe('stainlex conformance', () => {
  it('conformance is no longer a later-phase command', async () => {
    const { exitCode, stdout, requests } = await runCli(['conformance', '--target', 'typescript']);

    expect(laterPhaseCommands.map(({ name }) => name)).not.toContain('conformance');
    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        target: 'typescript',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: false,
        buildVariant: null,
        isOffline: false,
      },
    ]);
    expect(stdout).toBe(
      [
        ...auditedContractRows.map((row) => `PASS ${row}/${row}-1`),
        '13 passed, 0 failed; rows covered 13/13',
        '',
      ].join('\n'),
    );
  });

  // The filtering itself is the core runner spec's `--scenario retries/* runs only that row`.
  it('--scenario is repeatable and reaches the pipeline in order', async () => {
    const report: IConformanceReport = {
      target: 'typescript',
      runtime: null,
      results: [createPassedResult(ContractRow.retries, 'backoff')],
      uncoveredRows: [],
      exceptedRows: [],
      isFailing: false,
    };

    const { exitCode, stdout, requests } = await runCli(
      ['conformance', '--scenario', 'retries/*', '--target', 'typescript', '--scenario', 'slow'],
      report,
    );

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        target: 'typescript',
        scenarioPatterns: ['retries/*', 'slow'],
        runtime: null,
        isIsolated: false,
        buildVariant: null,
        isOffline: false,
      },
    ]);
    expect(stdout).toBe('PASS retries/backoff\n1 passed, 0 failed; rows covered 1/13\n');
  });

  it('a scenario re-run after an event-loop stall says so on its verdict line', async () => {
    const report: IConformanceReport = {
      target: 'typescript',
      runtime: null,
      results: [{ ...createPassedResult(ContractRow.retries, 'backoff'), rerunCount: 1 }],
      uncoveredRows: [],
      exceptedRows: [],
      isFailing: false,
    };

    const { stdout } = await runCli(
      ['conformance', '--scenario', 'retries/*', '--target', 'typescript'],
      report,
    );

    expect(stdout).toBe(
      'PASS retries/backoff (re-run 1 after an event-loop stall)\n1 passed, 0 failed; rows covered 1/13\n',
    );
  });

  it('a pattern matching nothing exits 2', async () => {
    const { exitCode, stdout, stderr } = await runCli(
      ['conformance', '--target', 'typescript', '--scenario', 'nope'],
      new ScenarioPatternUnmatchedException(['nope']),
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stdout).toBe('');
    expect(stderr).toContain("error: No conformance scenario matches 'nope'.");
  });

  it.each([
    ['an unknown target', new ConformanceDriverMissingException('cobol', ['typescript'])],
    [
      'an invalid scenario',
      new ScenarioInvalidException(
        { file: 'packages/conformance/scenarios/retries/broken.yml', line: 3, column: 1 },
        'the fixture is missing',
      ),
    ],
  ])('%s exits 2 with the reason on stderr', async (_name, error) => {
    const { exitCode, stdout, stderr } = await runCli(
      ['conformance', '--target', 'typescript'],
      error,
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stdout).toBe('');
    expect(stderr).toBe(`error: ${error.message}\n`);
  });

  it('--help states the MB-14 pattern rule and what no --scenario means', async () => {
    const { exitCode, stdout } = await runCli(['conformance', '--help']);
    // Commander wraps help at the terminal width, so the words are compared without the wrapping.
    const helpText = stdout.replaceAll(/\s+/g, ' ');

    expect(exitCode).toBe(ExitCode.success);
    expect(helpText).toContain('* matches any run of characters except /');
    expect(helpText).toContain('(default: every scenario, with the row audit)');
    expect(helpText).not.toContain('(default: [])');
  });

  it('--runtime reaches the pipeline, and the report names the runtime', async () => {
    const report: IConformanceReport = { ...passingReport, runtime: 'bun 1.2.19' };

    const pretty = await runCli(
      ['conformance', '--target', 'typescript', '--runtime', '/tools/bun.exe'],
      report,
    );
    const json = await runCli(
      ['conformance', '--target', 'typescript', '--runtime', '/tools/bun.exe', '--format', 'json'],
      report,
    );

    expect(pretty.requests).toEqual([
      {
        target: 'typescript',
        scenarioPatterns: null,
        runtime: resolve('/tools/bun.exe'),
        isIsolated: false,
        buildVariant: null,
        isOffline: false,
      },
    ]);
    expect(pretty.stdout.split('\n')[0]).toBe('runtime bun 1.2.19');
    expect(JSON.parse(json.stdout)).toMatchObject({ runtime: 'bun 1.2.19' });
  });

  it('--isolated reaches the pipeline (OD-68(b))', async () => {
    const { exitCode, requests } = await runCli([
      'conformance',
      '--target',
      'typescript',
      '--isolated',
    ]);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        target: 'typescript',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: true,
        buildVariant: null,
        isOffline: false,
      },
    ]);
  });

  it('--offline reaches the pipeline (M18 task 1355)', async () => {
    const { exitCode, requests } = await runCli(['conformance', '--target', 'python', '--offline']);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        target: 'python',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: false,
        buildVariant: null,
        isOffline: true,
      },
    ]);
  });

  it('--build-variant reaches the pipeline (M5 task 463)', async () => {
    const { exitCode, requests } = await runCli([
      'conformance',
      '--target',
      'go',
      '--build-variant',
      'v2',
    ]);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      {
        target: 'go',
        scenarioPatterns: null,
        runtime: null,
        isIsolated: false,
        buildVariant: 'v2',
        isOffline: false,
      },
    ]);
  });

  it('a --build-variant the driver lacks exits 2', async () => {
    const { exitCode, stderr } = await runCli(
      ['conformance', '--target', 'go', '--build-variant', 'v3'],
      new ConformanceBuildVariantUnknownException('go', 'v3', ['v1', 'v2']),
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain("error: The go conformance driver has no build variant 'v3'");
  });

  it('--runtime with a missing file exits 2', async () => {
    const { exitCode, stdout, stderr } = await runCli(
      ['conformance', '--target', 'typescript', '--runtime', '/tools/missing.exe'],
      new ConformanceRuntimeInvalidException('/tools/missing.exe', 'no such file'),
    );

    expect(exitCode).toBe(ExitCode.usage);
    expect(stdout).toBe('');
    expect(stderr).toContain("error: The conformance runtime '/tools/missing.exe'");
  });

  it('--target is required, and its help says so', async () => {
    const { exitCode, requests } = await runCli(['conformance']);
    const help = await runCli(['conformance', '--help']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
    expect(help.stdout).toMatch(
      /--target <target>\s+the target whose conformance driver runs \(required\)/,
    );
  });

  it('a failed scenario exits 1', async () => {
    const { exitCode, stdout } = await runCli(
      ['conformance', '--target', 'typescript'],
      failingReport,
    );

    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout).toBe(
      [
        'PASS retries/backoff',
        'FAIL errors/not-found',
        '  the status was 500, expected 404',
        '  no error class was thrown',
        '1 passed, 1 failed; rows covered 1/13',
        '',
      ].join('\n'),
    );
  });

  it('an unfiltered run with no webhooks scenario reports uncoveredRows [webhooks] and exits 1', async () => {
    const pretty = await runCli(['conformance', '--target', 'typescript'], uncoveredReport);
    const json = await runCli(
      ['conformance', '--target', 'typescript', '--format', 'json'],
      uncoveredReport,
    );

    expect(pretty.exitCode).toBe(ExitCode.failed);
    expect(pretty.stdout).toContain(
      'UNCOVERED webhooks\n12 passed, 0 failed; rows covered 12/13\n',
    );
    expect(json.exitCode).toBe(ExitCode.failed);
    expect(JSON.parse(json.stdout)).toMatchObject({
      uncoveredRows: ['webhooks'],
      exceptedRows: [],
      isFailing: true,
    });
  });

  it.each([
    ['a passing run', passingReport],
    ['a failed scenario', failingReport],
    ['an uncovered row', uncoveredReport],
  ])('--format json validates against schema --result: %s', async (_name, report) => {
    const schema = await runCli(['schema', '--result']);
    const conformance = await runCli(
      ['conformance', '--target', 'typescript', '--format', 'json'],
      report,
    );

    const validate = new Ajv({ allErrors: true }).compile(JSON.parse(schema.stdout) as object);
    const document: unknown = JSON.parse(conformance.stdout);
    const isValid = validate(document);

    expect(validate.errors ?? []).toEqual([]);
    expect(isValid).toBe(true);
    expect(Object.keys(document as object)).toEqual([
      'schemaVersion',
      'target',
      'runtime',
      'results',
      'uncoveredRows',
      'exceptedRows',
      'isFailing',
    ]);
    expect(document).toMatchObject({
      schemaVersion: 8,
      target: 'typescript',
      runtime: null,
      results: report.results,
      isFailing: report.isFailing,
    });
  });

  it('the five outcomes print their verdicts, an excepted row prints EXCEPTED, and it exits 0 (M5 task 401)', async () => {
    const report: IConformanceReport = {
      target: 'go',
      runtime: null,
      results: [
        createPassedResult(ContractRow.retries, 'backoff'),
        {
          ...createPassedResult(ContractRow.errors, 'status'),
          outcome: ScenarioOutcomeKind.divergence,
        },
        {
          ...createPassedResult(ContractRow.client, 'browser'),
          outcome: ScenarioOutcomeKind.notApplicable,
        },
        {
          ...createPassedResult(ContractRow.webhooks, 'signed'),
          outcome: ScenarioOutcomeKind.notWritten,
        },
      ],
      uncoveredRows: [],
      exceptedRows: [ContractRow.client, ContractRow.webhooks],
      isFailing: false,
    };

    const { exitCode, stdout } = await runCli(['conformance', '--target', 'go'], report);

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toBe(
      [
        'PASS retries/backoff',
        'DIVERGENCE errors/status',
        'NOT-APPLICABLE client/browser',
        'NOT-WRITTEN webhooks/signed',
        'EXCEPTED client',
        'EXCEPTED webhooks',
        '2 passed, 0 failed, 2 excepted; rows covered 2/13',
        '',
      ].join('\n'),
    );
  });
});

describe('stainlex conformance: where it builds', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes conformance builds under the cache directory, never the package', () => {
    const cacheDirectory = join(tmpdir(), 'stainlex-cache');
    vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
    const packageRoot = dirname(defaultConformanceDirectories.fixturesDirectory);

    const directories = toCacheConformanceDirectories(new EnvService().resolveCacheDirectory());

    expect(directories.builtFixturesDirectory).toBe(
      join(cacheDirectory, 'conformance', '.fixtures'),
    );
    // On Windows the two can be on different drives, and then the path between them is absolute.
    const fromPackage = relative(packageRoot, directories.builtFixturesDirectory);
    expect(fromPackage.startsWith('..') || isAbsolute(fromPackage)).toBe(true);
    expect(directories.scenariosDirectory).toBe(defaultConformanceDirectories.scenariosDirectory);
    expect(directories.fixturesDirectory).toBe(defaultConformanceDirectories.fixturesDirectory);
  });
});
