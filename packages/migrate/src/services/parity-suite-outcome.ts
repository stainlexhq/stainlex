import type { IChildProcessOutcome } from '@stainlex/writer-kit';

import {
  goFailurePattern,
  goSkipResult,
  goStartUpFailureMarkers,
  goTestResultPattern,
  pytestCountPattern,
  pytestFailurePattern,
  pytestRanWords,
  pytestSkippedWord,
  pytestStartUpExitCodes,
  pytestSummaryPattern,
  suiteOutputTailChars,
} from '../constants/parity-runner.constant.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { ParityTestRunner } from '../enums/parity-test-runner.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IParityDifference } from '../interfaces/i-parity-difference.js';
import type { IParityComparison } from '../interfaces/i-parity-comparison.js';
import type { IParitySuite } from '../interfaces/i-parity-suite.js';
import type { IWireRecording } from '../interfaces/i-wire-recording.js';
import { toCheckOutcome, toNotRunOutcome } from './parity-comparison.js';
import type { WireComparisonService } from './wire-comparison.service.js';

/**
 * Why check 3 did not run when the baseline suite exited `0`, sent nothing, and its runner reported
 * every collected test skipped. A controller ruling (M7 task 635, fix round 1): never a pass, never
 * a difference. A silent suite whose tests ran keeps §5's empty-recording difference.
 */
const baselineSkippedReason =
  'the baseline suite skipped every test (it exited 0 and sent no request)';

/**
 * Keeps the end of a command's output, on one line.
 *
 * @param output - what the command printed.
 * @returns at most {@link suiteOutputTailChars} characters, whitespace runs collapsed.
 */
export function toOutputTail(output: string): string {
  return output.slice(-suiteOutputTailChars).replaceAll(/\s+/g, ' ').trim();
}

/**
 * Lists the failing tests a suite command named.
 *
 * @param testRunner - the runner that printed the output.
 * @param output - what it printed.
 * @returns each failing test's id, once, in the order printed.
 */
export function listFailingTests(testRunner: ParityTestRunner, output: string): string[] {
  const pattern = testRunner === ParityTestRunner.pytest ? pytestFailurePattern : goFailurePattern;
  return [...new Set([...output.matchAll(pattern)].map((match) => match[1] ?? ''))];
}

/**
 * Says why a suite command never got to its tests, so its empty recording is never compared as if
 * the tests had run and sent nothing.
 *
 * @param testRunner - the runner the command ran.
 * @param outcome - how it ended.
 * @returns the reason, ending without a full stop; `null` when the tests ran, whether or not they
 *   passed. A run that exits `0` having sent nothing (every test skipped, as in hypeman-go 0.21.0)
 *   ran its tests.
 */
export function describeStartUpFailure(
  testRunner: ParityTestRunner,
  outcome: IChildProcessOutcome,
): string | null {
  const { exitCode, output } = outcome;
  if (exitCode === 0) {
    return null;
  }
  if (exitCode === null) {
    return `it was ended by ${outcome.signal ?? 'a signal'}: ${toOutputTail(output)}`;
  }
  return testRunner === ParityTestRunner.pytest
    ? describePytestStartUpFailure(exitCode, output)
    : describeGoStartUpFailure(exitCode, output);
}

/**
 * Reads a non-zero pytest exit code.
 *
 * @param exitCode - the code, not `0`.
 * @param output - what pytest printed.
 * @returns the reason for a start-up exit code, else `null`.
 */
function describePytestStartUpFailure(exitCode: number, output: string): string | null {
  const meaning = pytestStartUpExitCodes[exitCode];
  return meaning === undefined
    ? null
    : `it exited ${String(exitCode)} (${meaning}): ${toOutputTail(output)}`;
}

/**
 * Reads a non-zero `go test` exit code, which is `1` for a failing test and a broken build alike.
 *
 * @param exitCode - the code, not `0`.
 * @param output - what `go test` printed.
 * @returns the reason when a package could not be built or set up, or no test is named as failing;
 *   else `null`.
 */
function describeGoStartUpFailure(exitCode: number, output: string): string | null {
  const isBroken = goStartUpFailureMarkers.some((marker) => output.includes(marker));
  if (!isBroken && listFailingTests(ParityTestRunner.goTest, output).length > 0) {
    return null;
  }
  return `it exited ${String(exitCode)} before its tests ran: ${toOutputTail(output)}`;
}

/**
 * Check 1's run on the mock: reads the suite's outcomes on the new SDK into differences.
 *
 * @param suite - the target's suite, whose wire commands the outcomes are of.
 * @param outcomes - one per wire command, in order.
 * @param failingOnBaseline - tests that fail on the baseline SDK too: not a regression, so never a
 *   difference.
 * @returns one difference per failing test each command names outside `failingOnBaseline`, or one
 *   for a command that failed naming none (a build failure, a crash); empty when every command
 *   exited `0`.
 */
export function listRunDifferences(
  suite: IParitySuite,
  outcomes: readonly IChildProcessOutcome[],
  failingOnBaseline: readonly string[],
): IParityDifference[] {
  return outcomes.flatMap((outcome, index) => {
    if (outcome.exitCode === 0) {
      return [];
    }
    const failingTests = listFailingTests(suite.testRunner, outcome.output);
    const regressions = failingTests
      .filter((test) => !failingOnBaseline.includes(test))
      .map((test) => ({
        check: ParityCheckKind.compiledTests,
        subject: test,
        detail: 'the baseline test fails against the new SDK on the mock',
      }));
    const hasBrokenPackage = goStartUpFailureMarkers.some((marker) =>
      outcome.output.includes(marker),
    );
    if (failingTests.length > 0 && !hasBrokenPackage) {
      return regressions;
    }
    const command = suite.wireCommands[index]?.command ?? 'a suite command';
    const naming =
      failingTests.length === 0 ? 'naming no failing test' : 'beside its failing tests';
    return [
      ...regressions,
      {
        check: ParityCheckKind.compiledTests,
        subject: 'the baseline tests',
        detail: `${command} ${summariseRunFailure(suite.testRunner, outcome)} against the new SDK, ${naming}`,
      },
    ];
  });
}

/**
 * Summarises how a suite command failed, in words that are the same on every run and machine: the
 * exit code with pytest's meaning or Go's package marker, never the output itself, which carries
 * timings and scratch paths (P3).
 *
 * @param testRunner - the runner the command ran.
 * @param outcome - how it ended, not with exit code `0`.
 * @returns for example `exited 1 with a package [build failed]` or `exited 2 (interrupted)`.
 */
export function summariseRunFailure(
  testRunner: ParityTestRunner,
  outcome: IChildProcessOutcome,
): string {
  if (outcome.exitCode === null) {
    return `was ended by ${outcome.signal ?? 'a signal'}`;
  }
  const exited = `exited ${String(outcome.exitCode)}`;
  if (testRunner === ParityTestRunner.pytest) {
    const meaning = pytestStartUpExitCodes[outcome.exitCode];
    return meaning === undefined ? exited : `${exited} (${meaning})`;
  }
  const markers = goStartUpFailureMarkers.filter((marker) => outcome.output.includes(marker));
  return markers.length === 0
    ? exited
    : `${exited} with a package ${markers.join(' and a package ')}`;
}

/**
 * Lists the tests that fail on both SDKs: a failure the baseline already had is no regression, so
 * it is listed in the result (`failingOnBaseline`) and never reported as a difference.
 *
 * @param suite - the target's suite.
 * @param baselineOutcomes - the baseline SDK's run, one outcome per wire command.
 * @param headOutcomes - the new SDK's run, one outcome per wire command.
 * @returns each test failing in both runs, once, in the new SDK's order.
 */
export function listFailingOnBoth(
  suite: IParitySuite,
  baselineOutcomes: readonly IChildProcessOutcome[],
  headOutcomes: readonly IChildProcessOutcome[],
): string[] {
  const listAll = (outcomes: readonly IChildProcessOutcome[]): string[] =>
    outcomes.flatMap(({ output }) => listFailingTests(suite.testRunner, output));
  const baselineFailing = new Set(listAll(baselineOutcomes));
  return [...new Set(listAll(headOutcomes))].filter((test) => baselineFailing.has(test));
}

/**
 * Refuses a baseline suite run that never reached its tests (task 630's follow-up 2).
 *
 * @param suite - the target's suite.
 * @param recording - the baseline SDK's run.
 * @throws WireRecordingUnavailableException with the runner's real reason.
 */
function assertSuiteStarted(suite: IParitySuite, recording: IWireRecording): void {
  recording.outcomes.forEach((outcome, index) => {
    const reason = describeStartUpFailure(suite.testRunner, outcome);
    if (reason !== null) {
      const command = suite.wireCommands[index]?.command ?? 'a suite command';
      throw new WireRecordingUnavailableException(`${command} on the baseline SDK`, reason);
    }
  });
}

/**
 * Reads `go test -v` output's leaf results: a parent whose subtests all skip prints `--- PASS`, so
 * a name another result nests below (`TestB` of `TestB/sub`) is not read.
 *
 * @param output - what `go test -v` printed.
 * @returns each leaf test's result (`PASS`, `FAIL`, `SKIP`), in the order printed.
 */
function listGoLeafResults(output: string): string[] {
  const results = [...output.matchAll(goTestResultPattern)].map((match) => ({
    result: match[1] ?? '',
    name: match[2] ?? '',
  }));
  return results
    .filter(({ name }) => !results.some((other) => other.name.startsWith(`${name}/`)))
    .map(({ result }) => result);
}

/**
 * Says whether pytest's summary line counts skipped tests and no test that ran.
 *
 * @param output - what pytest printed.
 * @returns `true` for a summary such as `2 skipped`; `false` when a test ran or no summary was read.
 */
function isPytestAllSkipped(output: string): boolean {
  const summary = [...output.matchAll(pytestSummaryPattern)].at(-1)?.[1];
  if (summary === undefined) {
    return false;
  }
  const words = [...summary.matchAll(pytestCountPattern)]
    .filter((match) => Number(match[1]) > 0)
    .map((match) => match[2] ?? '');
  return words.includes(pytestSkippedWord) && !words.some((word) => pytestRanWords.includes(word));
}

/**
 * Says whether a suite run shows positive evidence that every collected test skipped: every
 * command exited `0` with its whole output kept, and its runner's own report names skipped tests
 * and no test that ran (`go test -v`'s leaf `--- SKIP:` lines; pytest's summary counts). Only the
 * verdict is kept, never the output, so no timing reaches a result (P3).
 *
 * @param testRunner - the runner the commands ran.
 * @param outcomes - one per suite command.
 * @returns `true` only on that evidence.
 */
function isEveryTestSkipped(
  testRunner: ParityTestRunner,
  outcomes: readonly IChildProcessOutcome[],
): boolean {
  if (outcomes.some(({ exitCode, isOutputCut }) => exitCode !== 0 || isOutputCut)) {
    return false;
  }
  if (testRunner === ParityTestRunner.pytest) {
    return outcomes.every(({ output }) => isPytestAllSkipped(output));
  }
  const leaves = outcomes.flatMap(({ output }) => listGoLeafResults(output));
  return leaves.length > 0 && leaves.every((result) => result === goSkipResult);
}

/**
 * Check 3: compares the two recordings, unless the baseline suite sent nothing and its runner
 * reported every test skipped.
 *
 * @param wireComparisonService - check 3's comparison.
 * @param idempotencyHeader - the config's idempotency header, or `null`.
 * @param recordings - the baseline SDK's run, then the new SDK's.
 * @param isBaselineSkipped - whether the baseline's runner reported every test skipped.
 * @returns check 3's outcome and differences: not run, with no difference, when the baseline sent
 *   nothing and skipped every test.
 */
export function compareWireRecordings(
  wireComparisonService: WireComparisonService,
  idempotencyHeader: string | null,
  recordings: readonly [IWireRecording, IWireRecording],
  isBaselineSkipped: boolean,
): Pick<IParityComparison, 'checks' | 'differences'> {
  const [baseline, head] = recordings;
  if (baseline.requests.length === 0 && isBaselineSkipped) {
    return {
      checks: [toNotRunOutcome(ParityCheckKind.wire, baselineSkippedReason)],
      differences: [],
    };
  }
  const differences = wireComparisonService.compare({
    baseline: baseline.requests,
    head: head.requests,
    idempotencyHeader,
  });
  return { checks: [toCheckOutcome(ParityCheckKind.wire, differences)], differences };
}

/**
 * Pairs the recorder's recordings with the two trees.
 *
 * @param recordings - what the recorder returned.
 * @returns the baseline SDK's run, then the new SDK's.
 * @throws WireRecordingUnavailableException when the recorder did not return one recording per tree.
 */
export function requireTreeRecordings(
  recordings: readonly IWireRecording[],
): [IWireRecording, IWireRecording] {
  const [baseline, head] = recordings;
  if (baseline === undefined || head === undefined) {
    throw new WireRecordingUnavailableException(
      'the wire recorder',
      `it returned ${String(recordings.length)} recordings for 2 trees`,
    );
  }
  return [baseline, head];
}

/**
 * Reads the two recordings into check 1's run differences and check 3's wire differences.
 *
 * @param wireComparisonService - check 3's comparison.
 * @param idempotencyHeader - the config's idempotency header, or `null`.
 * @param suite - the target's suite, whose output the runs printed.
 * @param recordings - the baseline SDK's run, then the new SDK's.
 * @returns the two checks' outcomes and differences, and the tests failing on both SDKs. Check 3
 *   is not run when the baseline suite sent nothing and its runner reported every test skipped.
 * @throws WireRecordingUnavailableException when the baseline's suite did not reach its tests, or
 *   the recorder did not return one recording per tree.
 */
export function compareSuiteRecordings(
  wireComparisonService: WireComparisonService,
  idempotencyHeader: string | null,
  suite: IParitySuite,
  recordings: readonly IWireRecording[],
): Omit<IParityComparison, 'checkedFiles'> {
  const [baseline, head] = requireTreeRecordings(recordings);
  assertSuiteStarted(suite, baseline);
  const failingOnBaseline = listFailingOnBoth(suite, baseline.outcomes, head.outcomes);
  const runDifferences = listRunDifferences(suite, head.outcomes, failingOnBaseline);
  const wire = compareWireRecordings(
    wireComparisonService,
    idempotencyHeader,
    [baseline, head],
    isEveryTestSkipped(suite.testRunner, baseline.outcomes),
  );
  return {
    checks: [toCheckOutcome(ParityCheckKind.compiledTests, runDifferences), ...wire.checks],
    differences: [...runDifferences, ...wire.differences],
    failingOnBaseline,
    baselineRequestCount: baseline.requests.length,
  };
}
