import type {
  IBaselineCheckRequest,
  IBaselineTestFailure,
  IScratchFile,
  ISurfaceReader,
} from '@stainlex/surface';

import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { ParityTestRunner } from '../enums/parity-test-runner.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IParityCheckRequest } from '../interfaces/i-parity-check-request.js';
import type { IParityComparison } from '../interfaces/i-parity-comparison.js';
import type { IParityCompileFindings } from '../interfaces/i-parity-compile-findings.js';
import type { IParityCompilePlan } from '../interfaces/i-parity-compile-plan.js';
import type { IParityRunnerParts } from '../interfaces/i-parity-runner-parts.js';
import type { IParitySuite } from '../interfaces/i-parity-suite.js';
import type { IParityTestChecks } from '../interfaces/i-parity-test-checks.js';
import type { IParityWriterCheck } from '../interfaces/i-parity-writer-check.js';
import type { IWireRecordingTree } from '../interfaces/i-wire-recording-tree.js';
import {
  toCompiledOnlyComparison,
  toCompileFailedComparison,
  toNotRunOutcome,
  toUnpinnedHeadComparison,
} from './parity-comparison.js';
import { compareJestRecordings, readJestReport } from './parity-jest-outcome.js';
import { compareSuiteRecordings } from './parity-suite-outcome.js';
import { runInInstalledTrees, runInSuiteTree } from './parity-suite-tree.js';
import { resolveTreeEnvironment, toCheckScopeResolver } from './parity-tree-environment.js';

/**
 * Builds checks 1 and 3 when neither runs.
 *
 * @param reason - why, ending without a full stop.
 * @returns both checks not run, no difference.
 */
function toTestChecksNotRun(reason: string): IParityTestChecks {
  return {
    checks: [
      toNotRunOutcome(ParityCheckKind.compiledTests, reason),
      toNotRunOutcome(ParityCheckKind.wire, reason),
    ],
    differences: [],
    failingOnBaseline: [],
  };
}

/**
 * Gives check 1's compile plan: the suite's own compile commands (Python, Go), or the new SDK's
 * writer check for a suite with none (TypeScript).
 *
 * @param parts - the runner's parts, for Python's per-tree check scope.
 * @param suite - the target's suite.
 * @param writerCheck - the new SDK's writer check, or `null`.
 * @returns the plan; `null` when the suite needs a writer check and none was given.
 */
function toCompilePlan(
  parts: IParityRunnerParts,
  suite: IParitySuite,
  writerCheck: IParityWriterCheck | null,
): IParityCompilePlan | null {
  if (suite.checkCommands !== null) {
    return {
      checkCommands: suite.checkCommands,
      buildConfigFiles: null,
      commandScope: toCheckScopeResolver(parts, suite),
    };
  }
  return writerCheck === null
    ? null
    : { checkCommands: writerCheck.checkCommands, buildConfigFiles: writerCheck.buildConfigFiles };
}

/**
 * Checks 1 and 3 (output parity §3, §5): compiles the baseline's tests against the new SDK, then
 * runs them on both SDKs through the recording proxy.
 *
 * @param parts - the runner's parts.
 * @param request - the target, both trees, the spec, the idempotency header, the writer check and
 *   the test toolchain.
 * @param reader - the target's reader, whose layout says which files are tests.
 * @param files - the baseline's test files.
 * @returns the two checks' outcomes and differences, and the files checked. A suite compiled by the
 *   writer check (TypeScript) stops after its compile step when no test toolchain was given.
 * @throws WireRecordingUnavailableException when the baseline's suite does not reach its tests.
 */
export async function compareTestChecks(
  parts: IParityRunnerParts,
  request: IParityCheckRequest,
  reader: ISurfaceReader,
  files: readonly IScratchFile[],
): Promise<IParityComparison> {
  const checkedFiles = files.map(({ path }) => path);
  const suite = parts.suites.find(({ target }) => target === request.target);
  const plan = suite === undefined ? null : toCompilePlan(parts, suite, request.writerCheck);
  if (suite === undefined || plan === null) {
    const reason = `checks 1 and 3 cannot run the ${request.target} target's tests`;
    return { ...toTestChecksNotRun(reason), checkedFiles };
  }
  if (files.length === 0) {
    return {
      ...toTestChecksNotRun("the baseline holds no tests under its target's test layout"),
      checkedFiles,
    };
  }
  const compileFindings = await compileTests(parts, request, reader, plan);
  if (compileFindings.differences.length > 0) {
    return { ...toCompileFailedComparison(compileFindings), checkedFiles };
  }
  if (suite.checkCommands === null && request.testToolchain === null) {
    return { ...toCompiledOnlyComparison(request.target), checkedFiles };
  }
  const checks = await runInSuiteTree(
    {
      headDirectory: request.headDirectory,
      baselineDirectory: request.baselineDirectory,
      layout: reader.baselineTests,
      testFiles: files,
      suiteFilePatterns: suite.baselineSuiteFiles,
    },
    (tree) => runInTrees(parts, request, suite, tree),
  );
  return {
    ...checks,
    failingOnBaseline: [...compileFindings.failingOnBaseline, ...checks.failingOnBaseline],
    checkedFiles,
  };
}

/**
 * Runs the compile commands over a seed with the baseline's tests laid on it.
 *
 * @param parts - the runner's parts.
 * @param checkRequest - the target, its reader, the compile commands and the SDK the tests are
 *   checked against.
 * @param baselineDirectory - the baseline tree, whose tests are laid over that SDK.
 * @returns the baseline tests that fail the check, each once.
 */
async function listCompileFailures(
  parts: IParityRunnerParts,
  checkRequest: IBaselineCheckRequest,
  baselineDirectory: string,
): Promise<readonly IBaselineTestFailure[]> {
  return parts.baselineCompileCheckService.listTestFailures(checkRequest, baselineDirectory);
}

/**
 * Check 1's compile step in the new SDK's Python check environment (M18 task 1357): takes the cached
 * environment and its pinned pyright, which the commands run on instead of any tool on `PATH`, and
 * releases it once the step ends.
 *
 * @param parts - the runner's parts.
 * @param request - the target and both trees.
 * @param reader - the target's reader.
 * @param plan - the target's compile commands, as {@link compileTestsIn} takes them.
 * @returns what {@link compileTestsIn} returns.
 * @throws BaselineCheckUnavailableException when the target's check environment could not be had.
 */
async function compileTests(
  parts: IParityRunnerParts,
  request: IParityCheckRequest,
  reader: ISurfaceReader,
  plan: IParityCompilePlan,
): Promise<IParityCompileFindings> {
  const lease = await parts.checkEnvironments.lease(request.target, request.headDirectory);
  try {
    return await compileTestsIn(parts, request, reader, {
      ...plan,
      checkEnvironment: lease.environment ?? undefined,
    });
  } finally {
    await lease.release();
  }
}

/**
 * Check 1's compile step: the baseline's tests type-checked against the new SDK (M6). A test file
 * whose same error the baseline SDK has too (OneBusAway's `internal/apijson/json_test.go` fails
 * `go vet` on the baseline itself) is no regression: it is listed as `failingOnBaseline`, as a
 * test failing on both SDKs is. The baseline-self compile runs only when the new SDK's has failures,
 * and only for a suite's own commands (Go, Python): TypeScript's check-only configs need the new
 * SDK's model, which a baseline tree has none of.
 *
 * @param parts - the runner's parts.
 * @param request - the target and both trees.
 * @param reader - the target's reader.
 * @param plan - the target's compile commands (its suite's, or its writer's lint step), the
 *   writer's check-only configs for a target with no suite (else `null`), and, for Python, what
 *   points each tree's check at its own SDK and the venv's interpreter.
 * @returns one difference per failing test, or per failed command naming none, outside the ones the
 *   baseline SDK fails identically, which are listed apart.
 */
async function compileTestsIn(
  parts: IParityRunnerParts,
  request: IParityCheckRequest,
  reader: ISurfaceReader,
  plan: IParityCompilePlan,
): Promise<IParityCompileFindings> {
  const toCheckRequest = (newOutputDirectory: string): IBaselineCheckRequest => ({
    target: request.target,
    reader,
    newOutputDirectory,
    ...plan,
    baseConfigFiles: null,
  });
  const { baselineDirectory, headDirectory } = request;
  const headFailures = await listCompileFailures(
    parts,
    toCheckRequest(headDirectory),
    baselineDirectory,
  );
  const isOnBaseline =
    plan.buildConfigFiles === null && headFailures.some(({ testFile }) => testFile !== null)
      ? toBaselineMatcher(
          await listCompileFailures(parts, toCheckRequest(baselineDirectory), baselineDirectory),
        )
      : (): boolean => false;
  const baselineFailures = headFailures.filter(isOnBaseline);
  return {
    differences: headFailures
      .filter((failure) => !baselineFailures.includes(failure))
      .map((failure) => ({
        check: ParityCheckKind.compiledTests,
        subject: failure.testFile ?? 'the baseline check',
        detail:
          failure.symbol === null
            ? `it no longer compiles against the new SDK: ${failure.message}`
            : `it no longer compiles against the new SDK (symbol ${failure.symbol}): ${failure.message}`,
      })),
    failingOnBaseline: [...new Set(baselineFailures.map(({ testFile }) => testFile ?? ''))],
  };
}

/**
 * Builds the test for a failure the baseline SDK has too: the same file, symbol and message. A
 * failure with no file (a crash, a config error) never matches, so it is never excused.
 *
 * @param baselineFailures - what the compile step found against the baseline SDK itself.
 * @returns whether a failure against the new SDK is one of them.
 */
function toBaselineMatcher(
  baselineFailures: readonly IBaselineTestFailure[],
): (failure: IBaselineTestFailure) => boolean {
  const toKey = ({ testFile, symbol, message }: IBaselineTestFailure): string =>
    JSON.stringify([testFile, symbol, message]);
  const baselineKeys = new Set(
    baselineFailures.filter(({ testFile }) => testFile !== null).map(toKey),
  );
  return (failure) => failure.testFile !== null && baselineKeys.has(toKey(failure));
}

/**
 * Pins each tree's SDK to its own run, records the suite in both and compares the recordings.
 *
 * @param parts - the runner's parts.
 * @param request - the baseline tree, the spec and the idempotency header.
 * @param suite - the target's suite commands.
 * @param headTree - the scratch copy of the new SDK with the baseline's tests laid over it.
 * @returns the two checks' outcomes and differences; when the new SDK's package cannot be pinned
 *   to its run, that as check 1's finding and check 3 not run.
 * @throws WireRecordingUnavailableException when the baseline's SDK cannot be pinned to its run,
 *   or its suite does not reach its tests.
 */
async function runInTrees(
  parts: IParityRunnerParts,
  request: IParityCheckRequest,
  suite: IParitySuite,
  headTree: string,
): Promise<IParityTestChecks> {
  const [baselineEnvironment, headEnvironment] = await Promise.all([
    resolveTreeEnvironment(parts, suite, request.baselineDirectory),
    resolveTreeEnvironment(parts, suite, headTree),
  ]);
  if (baselineEnvironment.failure !== null) {
    throw new WireRecordingUnavailableException(
      'python on the baseline SDK',
      `${baselineEnvironment.failure}: ${baselineEnvironment.evidence}`,
    );
  }
  if (headEnvironment.failure !== null) {
    return toUnpinnedHeadComparison(headEnvironment.failure);
  }
  const trees = [
    { directory: request.baselineDirectory, environment: baselineEnvironment.environment },
    { directory: headTree, environment: headEnvironment.environment },
  ];
  return runInInstalledTrees(request.testToolchain, trees, (installedTrees) =>
    recordAndCompare(parts, request, suite, installedTrees),
  );
}

/**
 * Records the suite in both trees and reads the runs into checks 1 and 3: jest's from the report
 * each run wrote into its tree, pytest's and `go test`'s from their output.
 *
 * @param parts - the runner's parts.
 * @param request - the spec and the idempotency header.
 * @param suite - the target's suite commands.
 * @param trees - the baseline tree, then the new SDK's, each ready to run in.
 * @returns the two checks' outcomes and differences.
 * @throws WireRecordingUnavailableException when the baseline's suite does not reach its tests.
 */
async function recordAndCompare(
  parts: IParityRunnerParts,
  request: IParityCheckRequest,
  suite: IParitySuite,
  trees: readonly IWireRecordingTree[],
): Promise<IParityTestChecks> {
  const recordings = await parts.wireRecordingService.record({
    specPath: request.specPath,
    trees,
    commands: suite.wireCommands,
    environment: suite.environment,
  });
  const { wireComparisonService } = parts;
  const { idempotencyHeader } = request;
  if (suite.testRunner !== ParityTestRunner.jest) {
    return compareSuiteRecordings(wireComparisonService, idempotencyHeader, suite, recordings);
  }
  const reports = await Promise.all(trees.map(({ directory }) => readJestReport(directory)));
  return compareJestRecordings({
    wireComparisonService,
    idempotencyHeader,
    suite,
    recordings,
    reports,
  });
}
