import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import { toForwardSlashes } from './baseline-test-files.js';

/**
 * Writes one failing test as the part of a message that follows its file: its symbol, when it has
 * one, and what the tool said.
 *
 * @param failure - the failure, which has a file.
 * @returns for example `(symbol Foo) message`.
 */
function describeTestFailure({ symbol, message }: IBaselineTestFailure): string {
  return `${symbol === null ? '' : `(symbol ${symbol}) `}${message}`;
}

/**
 * Writes the failures of one baseline test file as one message (M18 task 1354): one failure keeps the
 * single-failure wording, several are counted and listed in order.
 *
 * @param testFile - the file, relative to the SDK.
 * @param failures - its failures, in order; at least one.
 * @returns the message.
 */
function describeFileFailures(testFile: string, failures: readonly IBaselineTestFailure[]): string {
  const file = toForwardSlashes(testFile);
  const [only] = failures;
  if (failures.length === 1 && only !== undefined) {
    const symbol = only.symbol === null ? '' : ` (symbol ${only.symbol})`;
    return `The baseline test ${file}${symbol} no longer type-checks against the new output: ${only.message}`;
  }
  return `The baseline test ${file} no longer type-checks against the new output (${String(failures.length)} errors): ${failures.map(describeTestFailure).join('; ')}`;
}

/**
 * Builds the `Breaking/BaselineTestFailed` Errors of a check's failures, one per test file rather than
 * one per failure, so a break that fails many tests in a file reads as one finding (M18 task 1354). A
 * failure with no file (a crash, a config error, an error in the new SDK's own code) is its own Error,
 * whose message says what the command printed.
 *
 * @param target - the target the Errors name.
 * @param failures - the failures, sorted by file, symbol and message.
 * @returns the Errors, in the order of each file's first failure.
 */
export function buildBaselineFailureDiagnostics(
  target: string,
  failures: readonly IBaselineTestFailure[],
): IDiagnostic[] {
  const failuresByFile = new Map<string, IBaselineTestFailure[]>();
  for (const failure of failures) {
    if (failure.testFile !== null) {
      failuresByFile.set(failure.testFile, [
        ...(failuresByFile.get(failure.testFile) ?? []),
        failure,
      ]);
    }
  }
  const messages = failures.flatMap((failure) => {
    if (failure.testFile === null) {
      return [`The baseline check failed outside the baseline tests: ${failure.message}`];
    }
    const group = failuresByFile.get(failure.testFile);
    failuresByFile.delete(failure.testFile);
    return group === undefined ? [] : [describeFileFailures(failure.testFile, group)];
  });
  return messages.map((message) => ({
    code: 'Breaking/BaselineTestFailed',
    severity: DiagnosticSeverity.error,
    message,
    location: { spec: null, config: null, surface: null },
    target,
    fix: null,
  }));
}
