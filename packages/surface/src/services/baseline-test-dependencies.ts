import { tmpdir } from 'node:os';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IProcessRunner } from '@stainlex/writer-kit';

import {
  missingImportsProgram,
  pythonTestDependencies,
} from '../constants/python-test-dependencies.constant.js';
import { BaselineCheckUnavailableException } from '../exceptions/baseline-check-unavailable.exception.js';
import type { IBaselineCheckLimits } from '../interfaces/i-baseline-check-limits.js';
import type { IBaselineCheckRequest } from '../interfaces/i-baseline-check-request.js';
import type { ICheckEnvironment } from '../interfaces/i-check-environment.js';

/**
 * Imports the packages the Python baseline tests need in the check environment, and lists those that
 * do not import (M18 task 1354).
 *
 * @param runner - runs the check environment's Python.
 * @param limits - the time and output bounds of the run.
 * @param environment - the check environment whose interpreter imports them.
 * @returns the packages that do not import, in `pythonTestDependencies` order; none when all do.
 * @throws BaselineCheckUnavailableException when the interpreter cannot start or runs past its limit.
 */
async function listMissingTestDependencies(
  runner: IProcessRunner,
  limits: IBaselineCheckLimits,
  environment: ICheckEnvironment,
): Promise<string[]> {
  const outcome = await runner.run({
    command: environment.pythonInterpreter,
    args: ['-I', '-c', missingImportsProgram, ...pythonTestDependencies],
    cwd: tmpdir(),
    environment: {},
    timeoutMs: limits.timeoutMs,
    outputLimitChars: limits.outputLimitChars,
    isEnvironmentIsolated: false,
  });
  if (outcome.spawnError !== null || outcome.timedOut || outcome.exitCode !== 0) {
    throw new BaselineCheckUnavailableException(
      environment.pythonInterpreter,
      outcome.spawnError ??
        (outcome.timedOut ? 'it ran past its time limit' : outcome.output.trim()),
    );
  }
  const missing = new Set(outcome.output.split(/\r?\n/u).map((line) => line.trim()));
  return pythonTestDependencies.filter((name) => missing.has(name));
}

/**
 * Builds the `Toolchain/TestDependencyMissing` Error of one package the check environment lacks.
 *
 * @param target - the target the Error names.
 * @param packageName - the package that does not import.
 * @returns the Error, which says the baseline check was not run.
 */
function buildTestDependencyDiagnostic(target: string, packageName: string): IDiagnostic {
  return {
    code: 'Toolchain/TestDependencyMissing',
    severity: DiagnosticSeverity.error,
    message: `The ${target} baseline check was not run: \`${packageName}\` does not import in the check environment, so every baseline test that uses it would fail. Install it in the SDK's dev dependencies (\`requirements-dev.lock\`), then run the check again.`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: null,
  };
}

/**
 * Imports the packages the baseline tests need in the request's check environment, before any baseline
 * check (M18 task 1354), and builds one `Toolchain/TestDependencyMissing` Error per package that does
 * not import: pyright would otherwise report every test that imports it as a break.
 *
 * @param runner - runs the check environment's Python.
 * @param limits - the time and output bounds of the run.
 * @param request - the target and its check environment, when it has one.
 * @returns the Errors; none when every package imports or the target has no check environment.
 * @throws BaselineCheckUnavailableException when the environment's Python cannot run.
 */
export async function findMissingTestDependencies(
  runner: IProcessRunner,
  limits: IBaselineCheckLimits,
  request: IBaselineCheckRequest,
): Promise<IDiagnostic[]> {
  if (request.checkEnvironment === undefined) {
    return [];
  }
  const missing = await listMissingTestDependencies(runner, limits, request.checkEnvironment);
  return missing.map((packageName) => buildTestDependencyDiagnostic(request.target, packageName));
}
