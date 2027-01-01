import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';

import type { IChildProcessOutcome } from '@stainlex/writer-kit';

import { jestReportFile } from '../constants/wire-recording.constant.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IJestComparisonRequest } from '../interfaces/i-jest-comparison-request.js';
import type { IJestFileCount } from '../interfaces/i-jest-file-count.js';
import type { IJestReport } from '../interfaces/i-jest-report.js';
import type { IJestRunReport } from '../interfaces/i-jest-run-report.js';
import type { IParityComparison } from '../interfaces/i-parity-comparison.js';
import type { IParityDifference } from '../interfaces/i-parity-difference.js';
import { toCheckOutcome } from './parity-comparison.js';
import {
  compareWireRecordings,
  requireTreeRecordings,
  toOutputTail,
} from './parity-suite-outcome.js';

/** What jest calls a failed test, and a test file that failed (jest 29.7.0's JSON report). */
const jestFailedStatus = 'failed';

/**
 * jest's statuses for a test that did not run: skipped (`test.skip`, reported `pending`), left to do
 * (`test.todo`), and the rest of jest 29.7.0's `Status` (`@jest/test-result` `AssertionResult`).
 */
const jestNotRunStatuses: readonly string[] = ['pending', 'todo', 'skipped', 'disabled'];

/** What separates a test's `describe` titles and its own title in its id, as jest prints them. */
const jestTitleSeparator = ' › ';

/**
 * Says whether a parsed file is jest's JSON report.
 *
 * @param value - the parsed file.
 * @returns `true` when it has jest's test counts and its per-file results.
 */
function isJestReport(value: unknown): value is IJestReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'numTotalTests' in value &&
    typeof value.numTotalTests === 'number' &&
    'numTotalTestSuites' in value &&
    typeof value.numTotalTestSuites === 'number' &&
    'testResults' in value &&
    Array.isArray(value.testResults)
  );
}

/**
 * Writes a test file's path relative to the tree jest ran in, with forward slashes.
 *
 * @param roots - the tree, as given and through `realpath` (jest reports paths under the latter).
 * @param name - the file's absolute path, as jest reports it.
 * @returns for example `tests/index.test.ts`.
 */
function toTestFile(roots: readonly string[], name: string): string {
  const inside = roots
    .map((root) => relative(root, name))
    .find((path) => !path.startsWith('..') && !isAbsolute(path));
  return (inside ?? name).replaceAll('\\', '/');
}

/**
 * Reads the JSON report a jest run wrote into its tree, with every path made relative to the tree.
 *
 * @param directory - the tree jest ran in.
 * @returns the run's failing tests, broken files and counts; `null` when jest wrote no report or one
 *   that is not jest's, as when its config does not load.
 */
export async function readJestReport(directory: string): Promise<IJestRunReport | null> {
  const text = await readFile(join(directory, jestReportFile), 'utf8').catch(() => null);
  const parsed: unknown = text === null ? null : JSON.parse(text);
  if (!isJestReport(parsed)) {
    return null;
  }
  const roots = [directory, await realpath(directory)];
  const failingTests = parsed.testResults.flatMap(({ name, assertionResults }) =>
    assertionResults
      .filter(({ status }) => status === jestFailedStatus)
      .map(({ ancestorTitles, title }) =>
        [toTestFile(roots, name), ...ancestorTitles, title].join(jestTitleSeparator),
      ),
  );
  const brokenFiles = parsed.testResults
    .filter(({ status, assertionResults }) => {
      const hasFailedTest = assertionResults.some((result) => result.status === jestFailedStatus);
      return status === jestFailedStatus && !hasFailedTest;
    })
    .map(({ name }) => toTestFile(roots, name));
  const fileCounts = parsed.testResults.map(({ name, assertionResults }) => ({
    file: toTestFile(roots, name),
    tests: assertionResults.length,
    skipped: assertionResults.filter(({ status }) => jestNotRunStatuses.includes(status)).length,
  }));
  return {
    failingTests,
    brokenFiles,
    totalTests: parsed.numTotalTests,
    skippedTests: parsed.numPendingTests + parsed.numTodoTests,
    fileCounts,
  };
}

/**
 * Says why the baseline's jest run never got to its tests, so its empty recording is never compared
 * as if they had run and sent nothing.
 *
 * @param outcome - how the jest command ended.
 * @param report - its report, or `null` when it wrote none.
 * @returns the reason, ending without a full stop; `null` when its tests ran, passing or not.
 */
function describeJestStartUpFailure(
  outcome: IChildProcessOutcome,
  report: IJestRunReport | null,
): string | null {
  const tail = toOutputTail(outcome.output);
  if (outcome.exitCode === null) {
    return `it was ended by ${outcome.signal ?? 'a signal'}: ${tail}`;
  }
  if (report === null) {
    return `it exited ${String(outcome.exitCode)} with no jest report: ${tail}`;
  }
  if (report.brokenFiles.length > 0) {
    return `${String(report.brokenFiles.length)} test files failed to run (${report.brokenFiles.join(', ')}): ${tail}`;
  }
  return report.totalTests === 0 ? `it found no test: ${tail}` : null;
}

/**
 * Lists the new SDK's failing tests and broken files that are regressions.
 *
 * @param report - the new SDK's report, which names at least one.
 * @param failingOnBaseline - tests and files that fail on the baseline SDK too: no regression.
 * @returns one difference per broken file, then per failing test, outside `failingOnBaseline`.
 */
function listJestRegressions(
  report: IJestRunReport,
  failingOnBaseline: readonly string[],
): IParityDifference[] {
  const toDifferences = (subjects: readonly string[], detail: string): IParityDifference[] =>
    subjects
      .filter((subject) => !failingOnBaseline.includes(subject))
      .map((subject) => ({ check: ParityCheckKind.compiledTests, subject, detail }));
  return [
    ...toDifferences(
      report.brokenFiles,
      'the baseline test file fails to run against the new SDK on the mock',
    ),
    ...toDifferences(
      report.failingTests,
      'the baseline test fails against the new SDK on the mock',
    ),
  ];
}

/**
 * Summarises a new SDK's jest run that failed naming no test or file, in words that are the same on
 * every run and machine: how it ended, never its output (P3).
 *
 * @param command - the jest command's name.
 * @param outcome - how it ended.
 * @param report - its report, or `null` when it wrote none.
 * @returns the one difference.
 */
function summariseJestRunFailure(
  command: string,
  outcome: IChildProcessOutcome,
  report: IJestRunReport | null,
): IParityDifference {
  const ended =
    outcome.exitCode === null
      ? `was ended by ${outcome.signal ?? 'a signal'}`
      : `exited ${String(outcome.exitCode)}`;
  const naming = report === null ? 'with no jest report' : 'naming no failing test';
  return {
    check: ParityCheckKind.compiledTests,
    subject: 'the baseline tests',
    detail: `${command} ${ended} against the new SDK, ${naming}`,
  };
}

/**
 * Check 1's run on the mock: reads the new SDK's jest run into differences.
 *
 * @param command - the jest command's name.
 * @param outcome - how it ended.
 * @param report - its report, or `null` when it wrote none.
 * @param failingOnBaseline - tests and files that fail on the baseline SDK too: no regression.
 * @returns one difference per failing test or broken file outside `failingOnBaseline`, or one for a
 *   run that failed naming none; empty when it exited `0`. No output, timing or path is quoted (P3).
 */
function listJestRunDifferences(
  command: string,
  outcome: IChildProcessOutcome,
  report: IJestRunReport | null,
  failingOnBaseline: readonly string[],
): IParityDifference[] {
  if (outcome.exitCode === 0 && report !== null) {
    return [];
  }
  if (report !== null && listFailing(report).length > 0) {
    return listJestRegressions(report, failingOnBaseline);
  }
  return [summariseJestRunFailure(command, outcome, report)];
}

/**
 * Compares one baseline test file's counts with the new SDK's.
 *
 * @param baseline - the file's counts on the baseline SDK.
 * @param head - its counts on the new SDK; absent when the new SDK's run has no result for it.
 * @returns what the new SDK runs less of, ending without a full stop; `null` when it runs as many
 *   tests and skips no more.
 */
function describeCountShortfall(
  baseline: IJestFileCount,
  head: IJestFileCount | undefined,
): string | null {
  if (head === undefined) {
    return "the new SDK's jest run has no result for the baseline test file";
  }
  const shortfalls = [
    head.tests < baseline.tests
      ? `the new SDK runs ${String(head.tests)} of its ${String(baseline.tests)} tests`
      : null,
    head.skipped > baseline.skipped
      ? `the new SDK skips ${String(head.skipped)} of its tests where the baseline skips ${String(baseline.skipped)}`
      : null,
  ].filter((shortfall) => shortfall !== null);
  return shortfalls.length === 0 ? null : shortfalls.join('; ');
}

/**
 * Check 1's run on the mock, past exit codes: a new SDK that collects fewer of a baseline test
 * file's tests, or skips more of them, than the baseline does, even when its run exits `0`.
 *
 * @param baselineReport - the baseline SDK's report, or `null` (a start-up failure, already raised).
 * @param headReport - the new SDK's report, or `null` when it wrote none (already a difference).
 * @returns one difference per such file, in the baseline's order; a file that failed to run on the
 *   new SDK is left out, since it is already one.
 */
function listJestCountDifferences(
  baselineReport: IJestRunReport | null,
  headReport: IJestRunReport | null,
): IParityDifference[] {
  if (baselineReport === null || headReport === null) {
    return [];
  }
  return baselineReport.fileCounts
    .filter(({ file }) => !headReport.brokenFiles.includes(file))
    .flatMap((baseline) => {
      const head = headReport.fileCounts.find(({ file }) => file === baseline.file);
      const shortfall = describeCountShortfall(baseline, head);
      return shortfall === null
        ? []
        : [{ check: ParityCheckKind.compiledTests, subject: baseline.file, detail: shortfall }];
    });
}

/**
 * Lists a run's failing tests and broken files, the ids `failingOnBaseline` holds.
 *
 * @param report - the run's report, or `null`.
 * @returns the broken files, then the failing tests.
 */
function listFailing(report: IJestRunReport | null): string[] {
  return report === null ? [] : [...report.brokenFiles, ...report.failingTests];
}

/**
 * Says whether jest's own counts show every collected test of the baseline skipped: the command
 * exited `0` with its output whole, and its report counts tests, all of them skipped or todo.
 *
 * @param outcome - how the baseline's jest command ended.
 * @param report - its report, or `null`.
 * @returns `true` only on that evidence.
 */
function isJestEveryTestSkipped(
  outcome: IChildProcessOutcome,
  report: IJestRunReport | null,
): boolean {
  if (outcome.exitCode !== 0 || outcome.isOutputCut || report === null) {
    return false;
  }
  return report.totalTests > 0 && report.skippedTests === report.totalTests;
}

/**
 * Reads two jest runs into check 1's run differences and check 3's wire differences.
 *
 * @param request - the comparison, the idempotency header, the suite, both recordings and reports.
 * @returns the two checks' outcomes and differences, and what fails on both SDKs. Check 3 is not run
 *   when the baseline sent nothing and jest counted every test skipped.
 * @throws WireRecordingUnavailableException when the baseline's jest run did not reach its tests, or
 *   the recorder did not return one recording per tree.
 */
export function compareJestRecordings(
  request: IJestComparisonRequest,
): Omit<IParityComparison, 'checkedFiles'> {
  const [baseline, head] = requireTreeRecordings(request.recordings);
  const [baselineReport = null, headReport = null] = request.reports;
  const command = request.suite.wireCommands[0]?.command ?? 'jest';
  const [baselineOutcome, headOutcome] = [baseline.outcomes[0], head.outcomes[0]];
  if (baselineOutcome === undefined || headOutcome === undefined) {
    throw new WireRecordingUnavailableException(command, 'the recorder ran no jest command');
  }
  const startUpFailure = describeJestStartUpFailure(baselineOutcome, baselineReport);
  if (startUpFailure !== null) {
    throw new WireRecordingUnavailableException(`${command} on the baseline SDK`, startUpFailure);
  }
  const baselineFailing = listFailing(baselineReport);
  const failingOnBaseline = listFailing(headReport).filter((id) => baselineFailing.includes(id));
  const runDifferences = [
    ...listJestRunDifferences(command, headOutcome, headReport, failingOnBaseline),
    ...listJestCountDifferences(baselineReport, headReport),
  ];
  const wire = compareWireRecordings(
    request.wireComparisonService,
    request.idempotencyHeader,
    [baseline, head],
    isJestEveryTestSkipped(baselineOutcome, baselineReport),
  );
  return {
    checks: [toCheckOutcome(ParityCheckKind.compiledTests, runDifferences), ...wire.checks],
    differences: [...runDifferences, ...wire.differences],
    failingOnBaseline,
    baselineRequestCount: baseline.requests.length,
  };
}
