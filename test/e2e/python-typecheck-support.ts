/**
 * Support of the M5a type-check gate (`m5-python-typecheck.e2e.spec.ts`, task 427): writes each Python
 * SDK the gate checks, makes the offline venv the checkers resolve imports in, and runs mypy and
 * pyright the way the generated `scripts/lint` does (`mypy .` and `pyright`, in the SDK's root, under
 * its own `pyproject.toml`).
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { EnvService, ToolchainNotFoundException, ToolchainService } from '@stainlex/core';
import { ToolchainKind } from '@stainlex/writer-kit';
import { parseDocument } from 'yaml';

import { repositoryRoot } from './e2e-support.js';
import type { IPyrightDiagnostic } from '../../packages/surface/src/interfaces/i-pyright-report.js';
import { createTestPythonModule } from '../../packages/targets/python/src/services/python-fixture.spec-support.js';
import { buildFixtureModel } from '../../packages/targets/python/test/fixture-model.js';
import {
  execFileText,
  spawnCapture,
  writeFiles,
} from '../../packages/targets/python/test/python-process.js';
import {
  planPythonSeed,
  renderInstallRequirements,
  resolvePythonEnvironment,
} from '../../tools/seed-python-wheelhouse.mjs';
import { planPyrightSeed, seedCommand as pyrightSeedCommand } from '../../tools/seed-pyright.mjs';

/** One SDK the gate type-checks, or the shapes the Python writer refused in it. */
export interface IPythonSdkBuild {
  /** The fixture's directory name, or `anthropic` for the Anthropic-spec SDK. */
  readonly name: string;
  /** The written SDK's root; `null` when the writer refused the model and wrote nothing. */
  readonly sdkDirectory: string | null;
  /** Each refused shape as `<owner> :: <description>`, in model order; empty when written. */
  readonly refusals: readonly string[];
}

/** What one mypy run reported: its error lines and its closing summary line. */
export interface IMypyRun {
  /** The error lines, in the order printed. */
  readonly errors: readonly string[];
  /** `Success: no issues found in N source files` or `Found N errors in M files (...)`. */
  readonly summary: string;
}

/** The totals of pyright's `--outputjson` report (pyright's command-line documentation lists them). */
interface IPyrightSummary {
  /** How many files were analysed; 0 means the project matched nothing. */
  readonly filesAnalyzed: number;
  /** How many diagnostics are errors. */
  readonly errorCount: number;
}

/** Pyright's `--outputjson` report: its diagnostics and its totals. */
interface IPyrightSummaryReport {
  /** The diagnostics of every checked file. */
  readonly generalDiagnostics?: readonly IPyrightDiagnostic[];
  /** The totals; absent when pyright printed no report. */
  readonly summary?: IPyrightSummary;
}

/** The variable `ToolchainService` reads pyright from. */
const pyrightVariable = 'STAINLEX_TOOLCHAIN_PYRIGHT';

/** The conformance fixtures, written for TypeScript; each is given a Python package as conformance does. */
const conformanceFixturesDirectory = join(repositoryRoot, 'packages', 'conformance', 'fixtures');

/** The parity check's Anthropic pin: the derived config, its full form, and the cached spec. */
const anthropicParityDirectory = join(repositoryRoot, 'test', 'parity', 'anthropic-0.85.0');
const anthropicSpecPath = join(
  repositoryRoot,
  'test',
  'parity',
  '.cache',
  'anthropic-0.85.0-openapi.json',
);

/** A venv's Python, by platform. */
const venvPython =
  process.platform === 'win32' ? join('Scripts', 'python.exe') : join('bin', 'python');

/** mypy's closing line, printed only when it finished checking. */
const mypySummaryPattern = /^(Success: no issues found|Found \d+ errors?) in \d+ /u;

/** A mypy error line: `<path>:<line>: error: <message>`. */
const mypyErrorPattern = /^\S[^\n]*:\d+: error: /u;

/**
 * Builds a staged source directory's SDK model and writes its SDK when the writer admits it.
 *
 * @param name - the SDK's name in the gate.
 * @param sourceDirectory - holds `stainless.yml` and `openapi.yml`.
 * @param sdkDirectory - where the SDK is written.
 * @returns the build: the SDK's root, or the refused shapes.
 */
async function writeSdk(
  name: string,
  sourceDirectory: string,
  sdkDirectory: string,
): Promise<IPythonSdkBuild> {
  const { pythonWriter } = createTestPythonModule();
  const model = await buildFixtureModel(sourceDirectory, ['python']);
  const { shapes } = pythonWriter.inspect(model);
  if (shapes.length > 0) {
    return {
      name,
      sdkDirectory: null,
      refusals: shapes.map(({ owner, description }) => `${owner} :: ${description}`),
    };
  }
  writeFiles(
    sdkDirectory,
    await pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    }),
  );
  return { name, sdkDirectory, refusals: [] };
}

/**
 * Writes every conformance fixture's Python SDK, with the overlay conformance gives a fixture that
 * names no Python package (`targets.python.package_name: acme`).
 *
 * @param scratchRoot - the suite's scratch directory.
 * @returns one build per fixture, in name order.
 */
export async function buildConformanceFixtureSdks(scratchRoot: string): Promise<IPythonSdkBuild[]> {
  const builds: IPythonSdkBuild[] = [];
  for (const name of readdirSync(conformanceFixturesDirectory).sort()) {
    const sourceDirectory = join(scratchRoot, 'source', name);
    cpSync(join(conformanceFixturesDirectory, name), sourceDirectory, { recursive: true });
    const configPath = join(sourceDirectory, 'stainless.yml');
    const config = parseDocument(readFileSync(configPath, 'utf8'));
    if (!config.hasIn(['targets', 'python', 'package_name'])) {
      config.setIn(['targets', 'python', 'package_name'], 'acme');
    }
    writeFileSync(configPath, config.toString());
    builds.push(await writeSdk(name, sourceDirectory, join(scratchRoot, 'sdk', name)));
  }
  return builds;
}

/**
 * Writes the Anthropic-spec SDK: the pinned spec (SHA-256 `04225437…`, `pnpm parity:fetch`) with the
 * derived `stainless.yml` and, as its only change, the `targets.python` block of `compile.stainless.yml`
 * (derivation log, "M7: the Python and Go sections").
 *
 * @param scratchRoot - the suite's scratch directory.
 * @returns the build.
 * @throws Error naming `pnpm parity:fetch` when the spec is not cached.
 */
export async function buildAnthropicSdk(scratchRoot: string): Promise<IPythonSdkBuild> {
  if (!existsSync(anthropicSpecPath)) {
    throw new Error(`${anthropicSpecPath} is missing: run \`pnpm parity:fetch\` once, online.`);
  }
  const sourceDirectory = join(scratchRoot, 'source', 'anthropic');
  mkdirSync(sourceDirectory, { recursive: true });
  copyFileSync(anthropicSpecPath, join(sourceDirectory, 'openapi.yml'));
  const config = parseDocument(
    readFileSync(join(anthropicParityDirectory, 'stainless.yml'), 'utf8'),
  );
  const compileConfig = parseDocument(
    readFileSync(join(anthropicParityDirectory, 'compile.stainless.yml'), 'utf8'),
  );
  config.setIn(['targets', 'python'], compileConfig.getIn(['targets', 'python'], true));
  writeFileSync(join(sourceDirectory, 'stainless.yml'), config.toString());
  return writeSdk('anthropic', sourceDirectory, join(scratchRoot, 'sdk', 'anthropic'));
}

/**
 * Creates a venv of the seeded interpreter of one Python minor with no package installed, offline:
 * a checker that resolves no third-party import, the same on every machine.
 *
 * @param scratchRoot - the suite's scratch directory.
 * @param pythonMinor - the Python minor, such as `3.9`.
 * @returns the venv's Python.
 */
export async function createBareVenv(scratchRoot: string, pythonMinor: string): Promise<string> {
  const uv = new ToolchainService(new EnvService()).resolve(ToolchainKind.uv);
  const venv = join(scratchRoot, `venv-${pythonMinor}`);
  await execFileText(
    uv,
    ['venv', '--offline', '--no-python-downloads', '--python', pythonMinor, venv],
    { env: new EnvService().resolveChildEnvironment(resolvePythonEnvironment(repositoryRoot)) },
  );
  return join(venv, venvPython);
}

/**
 * Creates the venv the checkers resolve imports in: the seeded interpreter of one Python minor with
 * every pinned wheel for Pydantic v2 (the runtime, the test harness and mypy), offline.
 *
 * @param scratchRoot - the suite's scratch directory.
 * @param pythonMinor - the Python minor, such as `3.9`.
 * @returns the venv's Python.
 */
export async function createCheckerVenv(scratchRoot: string, pythonMinor: string): Promise<string> {
  const uv = new ToolchainService(new EnvService()).resolve(ToolchainKind.uv);
  const requirements = join(scratchRoot, 'requirements.txt');
  writeFileSync(requirements, renderInstallRequirements(repositoryRoot, 2));
  const seeded = {
    env: new EnvService().resolveChildEnvironment(resolvePythonEnvironment(repositoryRoot)),
  };
  const python = await createBareVenv(scratchRoot, pythonMinor);
  const { installFlags } = planPythonSeed(repositoryRoot, scratchRoot);
  await execFileText(
    uv,
    ['pip', 'install', ...installFlags, '--python', python, '-r', requirements],
    seeded,
  );
  return python;
}

/** The development-mode file `linkSdkIntoVenv` writes; one, so linking an SDK replaces the last one. */
const linkedSdkFile = '_stainlex_checked_sdk.pth';

/**
 * Installs an SDK into a venv in development mode, as `scripts/bootstrap`'s `rye sync` or `uv sync`
 * installs it, so the checkers resolve the package from the venv as they do in the SDK's own CI.
 *
 * @remarks
 * hatchling 1.26.3, the generated build backend, builds that install as a single `.pth` file naming the
 * SDK's `src` (`hatchling/builders/wheel.py:541-552`: `add_to_path`, renamed `_<name>.pth`). Building
 * it needs `editables`, which the offline wheelhouse does not hold, so the file is written as hatchling
 * writes it. Under that install, mypy reads the modules `[tool.mypy]` excludes (`_files.py`) as an
 * installed package; with the SDK not installed, I's own `_files.py` fails mypy 1.17.1
 * (`I _files.py:54-114@12b6674`), installed it passes. The fixtures all ship `acme`, so one SDK is
 * linked at a time.
 *
 * @param python - the venv's Python.
 * @param sdkDirectory - the SDK's root.
 */
export async function linkSdkIntoVenv(python: string, sdkDirectory: string): Promise<void> {
  const { stdout } = await execFileText(python, [
    '-I',
    '-c',
    'import sysconfig; print(sysconfig.get_path("purelib"))',
  ]);
  writeFileSync(
    join(stdout.trim(), linkedSdkFile),
    `${join(sdkDirectory, 'src')}
`,
  );
}

/**
 * Reads the Python minor an SDK's `.python-version` pins.
 *
 * @param sdkDirectory - the SDK's root.
 * @returns the minor, such as `3.9` for `3.9.18`.
 */
export function readPinnedPythonMinor(sdkDirectory: string): string {
  return readFileSync(join(sdkDirectory, '.python-version'), 'utf8')
    .trim()
    .split('.')
    .slice(0, 2)
    .join('.');
}

/**
 * Tells whether a module imports in the venv.
 *
 * @param python - the venv's Python.
 * @param module - the module.
 * @returns `true` when `import <module>` succeeds.
 */
export async function canImport(python: string, module: string): Promise<boolean> {
  return (await spawnCapture(python, ['-I', '-c', `import ${module}`])).status === 0;
}

/**
 * Runs `mypy .` in the SDK's root, as `scripts/lint` does.
 *
 * The cache must be the SDK's own. mypy records each module under its path as given, which `mypy .`
 * makes relative (`src/acme/...` in every SDK), and trusts a cached module whose path, size and
 * whole-second mtime match without hashing the file. The SDKs share their package name and are written
 * within the same second, so a shared cache let one SDK's modules stand in for another's (a CI-only
 * "Cannot find implementation or library stub" on Linux).
 *
 * @param python - the venv's Python.
 * @param sdkDirectory - the SDK's root.
 * @param cacheDirectory - mypy's cache for this SDK and Python alone.
 * @returns the error lines and the summary line.
 * @throws Error with mypy's output when it printed no summary: it crashed or never checked.
 */
export async function runMypy(
  python: string,
  sdkDirectory: string,
  cacheDirectory: string,
): Promise<IMypyRun> {
  const { stdout, stderr } = await spawnCapture(
    python,
    ['-m', 'mypy', '--cache-dir', cacheDirectory, '.'],
    {
      cwd: sdkDirectory,
    },
  );
  const lines = stdout.split(/\r?\n/u);
  const summary = lines.find((line) => mypySummaryPattern.test(line));
  if (summary === undefined) {
    throw new Error(`mypy did not finish checking ${sdkDirectory}:\n${stdout}\n${stderr}`);
  }
  return { errors: lines.filter((line) => mypyErrorPattern.test(line)), summary };
}

/**
 * The process environment with the seeded pyright as `STAINLEX_TOOLCHAIN_PYRIGHT` when the variable is
 * unset; a set variable, even an empty one, is left as it is.
 */
class SeededPyrightEnvService extends EnvService {
  /**
   * @param seededEntry - the seeded npm package's entry point.
   */
  constructor(private readonly seededEntry: string) {
    super();
  }

  /** {@inheritDoc EnvService.resolveChildEnvironment} */
  override resolveChildEnvironment(variables: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
    const isUnset = this.resolveProcessEnvironment()[pyrightVariable] === undefined;
    const defaults: Readonly<Record<string, string>> = isUnset
      ? { [pyrightVariable]: this.seededEntry }
      : {};
    return super.resolveChildEnvironment({ ...defaults, ...variables });
  }
}

/**
 * Resolves pyright through `ToolchainService`: `STAINLEX_TOOLCHAIN_PYRIGHT` when set, else the seeded
 * npm package (`pnpm seed:pyright`), so a run with neither fails with `Toolchain/NotFound`.
 *
 * @returns the program and the arguments before pyright's own: Node and the entry point for the npm
 *   package's Node script, else the executable alone.
 * @throws Error with the `Toolchain/NotFound` line and the seed command, when pyright is missing.
 */
export function resolvePyrightCommand(): readonly string[] {
  const seededEntry = planPyrightSeed(repositoryRoot).entryPath;
  try {
    const pyright = new ToolchainService(new SeededPyrightEnvService(seededEntry)).resolve(
      ToolchainKind.pyright,
    );
    return pyright.endsWith('.js') ? [process.execPath, pyright] : [pyright];
  } catch (error) {
    if (error instanceof ToolchainNotFoundException) {
      throw new Error(
        `${error.diagnosticCode}: ${error.message} Run \`${pyrightSeedCommand}\` once, online, to seed the pinned pyright into ${seededEntry}.`,
        { cause: error },
      );
    }
    throw error;
  }
}

/**
 * Reads the version pyright reports.
 *
 * @param command - the program and its leading arguments, from `resolvePyrightCommand`.
 * @returns what `pyright --version` prints, trimmed.
 */
export async function readPyrightVersion(command: readonly string[]): Promise<string> {
  const [program = '', ...leading] = command;
  return (await spawnCapture(program, [...leading, '--version'])).stdout.trim();
}

/**
 * Runs pyright over the SDK's project, as `scripts/lint` does, with the venv as its interpreter.
 *
 * @param command - the program and its leading arguments, from `resolvePyrightCommand`.
 * @param python - the venv's Python, which third-party imports resolve through.
 * @param sdkDirectory - the SDK's root, whose `[tool.pyright]` table applies.
 * @returns each error as `<file>: <rule>: <message>`.
 * @throws Error with pyright's output when it printed no report, or analysed no file.
 */
export async function runPyright(
  command: readonly string[],
  python: string,
  sdkDirectory: string,
): Promise<string[]> {
  const [program = '', ...leading] = command;
  const { stdout, stderr } = await spawnCapture(
    program,
    [...leading, '--outputjson', '--pythonpath', python, '--project', sdkDirectory],
    { cwd: sdkDirectory },
  );
  const report = parsePyrightReport(stdout);
  if (report?.summary === undefined || report.summary.filesAnalyzed === 0) {
    throw new Error(`pyright did not check ${sdkDirectory}:\n${stdout}\n${stderr}`);
  }
  return (report.generalDiagnostics ?? [])
    .filter(({ severity }) => severity === 'error')
    .map(({ file, rule, message }) => `${file ?? ''}: ${rule ?? 'syntax'}: ${message ?? ''}`);
}

/**
 * Says whether parsed pyright output is a report: an object whose diagnostics, when present, are an array
 * and whose summary, when present, is an object.
 *
 * @param value - the parsed stdout.
 * @returns `true` when it has the shape `IPyrightSummaryReport` describes.
 */
function isPyrightReport(value: unknown): value is IPyrightSummaryReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    (!('generalDiagnostics' in value) || Array.isArray(value.generalDiagnostics)) &&
    (!('summary' in value) || (typeof value.summary === 'object' && value.summary !== null))
  );
}

/**
 * Reads pyright's `--outputjson` output.
 *
 * @param stdout - what pyright printed.
 * @returns the report, or `null` when the output is not a report (a configuration error, for one).
 */
function parsePyrightReport(stdout: string): IPyrightSummaryReport | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return isPyrightReport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
