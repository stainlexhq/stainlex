import { readdir, realpath, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join, relative } from 'node:path';

import type { IBaselineCommandScope, IBaselineCommandScopeResolver } from '@stainlex/surface';
import { ToolchainKind } from '@stainlex/writer-kit';

import {
  pythonImportGuardScript,
  pythonNonSdkPackages,
  pythonPathVariable,
  pythonSourceDirectory,
} from '../constants/parity-runner.constant.js';
import { ParityTestRunner } from '../enums/parity-test-runner.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IParityRunnerParts } from '../interfaces/i-parity-runner-parts.js';
import type { IParitySuite } from '../interfaces/i-parity-suite.js';
import type { IParityTreeEnvironment } from '../interfaces/i-parity-tree-environment.js';
import type { IPythonImportRoot } from '../interfaces/i-python-import-root.js';

/** The parts the tree isolation runs its import guard with. */
type IsolationParts = Pick<
  IParityRunnerParts,
  'processRunner' | 'toolchain' | 'limits' | 'inheritedPythonPath'
>;

/**
 * Says whether a path is a directory.
 *
 * @param path - the path.
 * @returns `true` for a directory; `false` for a file or nothing.
 */
async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}

/**
 * Lists the Python packages directly under a directory.
 *
 * @param directory - the directory.
 * @returns each subdirectory holding an `__init__.py`, outside {@link pythonNonSdkPackages}, sorted.
 */
async function listPythonPackages(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const candidates = entries
    .filter((entry) => entry.isDirectory() && !pythonNonSdkPackages.includes(entry.name))
    .map((entry) => entry.name);
  const markers = await Promise.all(
    candidates.map(
      async (name) =>
        (await stat(join(directory, name, '__init__.py')).catch(() => null))?.isFile() === true,
    ),
  );
  return candidates.filter((_name, index) => markers[index] === true).sort();
}

/**
 * Finds a Python SDK tree's import root: `src` when it holds a package (the src layout of every
 * pinned baseline), else the tree itself (a flat layout).
 *
 * @param directory - the tree.
 * @returns the import root and its packages, or `null` when the tree holds no package to import.
 */
export async function findPythonImportRoot(directory: string): Promise<IPythonImportRoot | null> {
  const sourceDirectory = join(directory, pythonSourceDirectory);
  const sourcePackages = (await isDirectory(sourceDirectory))
    ? await listPythonPackages(sourceDirectory)
    : [];
  if (sourcePackages.length > 0) {
    return { importRoot: sourceDirectory, packages: sourcePackages };
  }
  const packages = await listPythonPackages(directory);
  return packages.length === 0 ? null : { importRoot: directory, packages };
}

/**
 * Says whether a file lies inside a directory, both read through `realpath`, so a short (8.3) name
 * on one side and a long one on the other never decide it.
 *
 * @param directory - the directory, which exists.
 * @param file - the file, which may not exist; then it is compared as printed.
 * @returns `true` when it is the directory or below it.
 */
async function isInside(directory: string, file: string): Promise<boolean> {
  const [realDirectory, realFile] = await Promise.all([
    realpath(directory),
    realpath(file).catch(() => file),
  ]);
  const fromDirectory = relative(realDirectory, realFile);
  return !fromDirectory.startsWith('..') && !isAbsolute(fromDirectory);
}

/**
 * Reads the guard's `<package>=<file>` lines into the file of each package.
 *
 * @param stdout - what the guard printed.
 * @param packages - the packages it imported.
 * @returns each package's file, or `''` for one it printed no line for.
 */
function readGuardFiles(stdout: string, packages: readonly string[]): string[] {
  const lines = stdout.split('\n').map((line) => line.trim());
  return packages.map((name) => {
    const prefix = `${name}=`;
    return lines.find((line) => line.startsWith(prefix))?.slice(prefix.length) ?? '';
  });
}

/**
 * Runs the import guard in a tree and checks every package resolves inside it.
 *
 * @param parts - the runner, the toolchain and the limits.
 * @param directory - the tree.
 * @param root - its import root and packages.
 * @param environment - the variables the suite will run with.
 * @returns the guard's verdict: no failure, or why and what it saw.
 * @throws WireRecordingUnavailableException when the guard cannot start or runs past its limit.
 */
async function guardPythonImports(
  parts: IsolationParts,
  directory: string,
  root: IPythonImportRoot,
  environment: Readonly<Record<string, string>>,
): Promise<IParityTreeEnvironment> {
  const outcome = await parts.processRunner.run({
    command: parts.toolchain.resolve(ToolchainKind.python),
    args: ['-c', pythonImportGuardScript, ...root.packages],
    cwd: directory,
    environment,
    timeoutMs: parts.limits.timeoutMs,
    outputLimitChars: parts.limits.outputLimitChars,
    isEnvironmentIsolated: false,
  });
  if (outcome.spawnError !== null || outcome.timedOut) {
    throw new WireRecordingUnavailableException(
      'python',
      outcome.spawnError ?? 'its import guard ran past its time limit',
    );
  }
  if (outcome.exitCode !== 0) {
    const failure = `its import guard exited ${String(outcome.exitCode)}`;
    return { environment, failure, evidence: outcome.output.trim() };
  }
  const files = readGuardFiles(outcome.stdout, root.packages);
  const insides = await Promise.all(files.map((file) => isInside(directory, file)));
  const outside = insides.indexOf(false);
  if (outside === -1) {
    return { environment, failure: null, evidence: '' };
  }
  const name = root.packages[outside] ?? '';
  return {
    environment,
    failure: `the suite would import ${name} from outside the SDK tree`,
    evidence: `${name} resolves to ${files[outside] ?? ''}, outside ${directory}`,
  };
}

/**
 * Puts a tree's import root ahead of the caller's own `PYTHONPATH`.
 *
 * @param importRoot - the tree's import root.
 * @param inherited - the caller's `PYTHONPATH`, or `null` when it has none.
 * @returns the `PYTHONPATH` value.
 */
function toPythonPath(importRoot: string, inherited: string | null): string {
  return inherited === null || inherited === ''
    ? importRoot
    : `${importRoot}${delimiter}${inherited}`;
}

/**
 * Gives a tree's own arguments and variables for the baseline compile check, so pyright reads that
 * tree's SDK from its import root (`src` for a src layout, else the tree itself, as the suite run
 * finds it). The interpreter whose packages it resolves is the check environment's, which the compile
 * check adds as `--pythonpath` (M18 task 1357).
 *
 * @remarks
 * pyright is given the baseline's test files, so it judges only them (M7 parity round 2, a stainlex
 * rule): it still reads the SDK they import, but an error in a file that is no baseline test, such
 * as the new SDK's own `noxfile.py` or a test only the new SDK has, fails nothing. Given files,
 * pyright checks those alone under the project's own config (seeded pyright 1.1.399); an error in a
 * baseline test is still reported.
 *
 * @param parts - the caller's own `PYTHONPATH`.
 * @param directory - the tree the check runs in.
 * @param testFiles - the baseline's test files, relative to the tree.
 * @returns each test file's absolute path, and the tree's `PYTHONPATH`.
 * @throws WireRecordingUnavailableException for no test file: given none, pyright would check the
 *   whole project, which the rule above forbids (M7 parity round 3).
 */
async function resolveCheckScope(
  parts: Pick<IsolationParts, 'inheritedPythonPath'>,
  directory: string,
  testFiles: readonly string[],
): Promise<IBaselineCommandScope> {
  if (testFiles.length === 0) {
    throw new WireRecordingUnavailableException(
      'pyright',
      'the baseline has no test file to check, and pyright given none would check the whole project',
    );
  }
  const root = await findPythonImportRoot(directory);
  return {
    extraArgs: testFiles.map((path) => join(directory, path)),
    environment: {
      [pythonPathVariable]: toPythonPath(root?.importRoot ?? directory, parts.inheritedPythonPath),
    },
  };
}

/**
 * Gives a suite's compile check what points each tree's check at its own SDK: pytest's Python target
 * needs it (see {@link resolveCheckScope}); `go vet` builds the module it is in and needs none.
 *
 * @param parts - the caller's own `PYTHONPATH`.
 * @param suite - the target's suite.
 * @returns the resolver, or `undefined` for a target whose check needs none.
 */
export function toCheckScopeResolver(
  parts: Pick<IsolationParts, 'inheritedPythonPath'>,
  suite: IParitySuite,
): IBaselineCommandScopeResolver | undefined {
  return suite.testRunner === ParityTestRunner.pytest
    ? (tree, testFiles): Promise<IBaselineCommandScope> => resolveCheckScope(parts, tree, testFiles)
    : undefined;
}

/**
 * Gives a tree's own variables for its suite run, so the suite exercises that tree's SDK and no
 * other: for pytest, `PYTHONPATH` with the tree's import root first, checked by an import guard;
 * for `go test`, none, since a Go module's tests build the module they are in; for jest, none, since
 * the tree's own `jest.config.ts` maps the package's name to its own `src/`.
 *
 * @param parts - the runner, the toolchain, the limits and the caller's own `PYTHONPATH`.
 * @param suite - the target's suite, whose runner and variables the guard runs with.
 * @param directory - the tree.
 * @returns the variables only this tree's run gets, or why its SDK cannot be pinned to the run. The
 *   caller decides: a baseline that cannot be pinned is a start-up failure, a head one check 1's
 *   finding.
 * @throws WireRecordingUnavailableException when the guard cannot start or runs past its limit.
 */
export async function resolveTreeEnvironment(
  parts: IsolationParts,
  suite: IParitySuite,
  directory: string,
): Promise<IParityTreeEnvironment> {
  if (suite.testRunner !== ParityTestRunner.pytest) {
    return { environment: {}, failure: null, evidence: '' };
  }
  const root = await findPythonImportRoot(directory);
  if (root === null) {
    return {
      environment: {},
      failure: `no Python package was found under ${pythonSourceDirectory}/ or at the tree's root`,
      evidence: directory,
    };
  }
  const environment = {
    [pythonPathVariable]: toPythonPath(root.importRoot, parts.inheritedPythonPath),
  };
  const verdict = await guardPythonImports(parts, directory, root, {
    ...suite.environment,
    ...environment,
  });
  return { ...verdict, environment };
}
