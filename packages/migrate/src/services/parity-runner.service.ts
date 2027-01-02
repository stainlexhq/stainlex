import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { RevisionNotFoundException } from '@stainlex/repo';
import { describeSurfaceChange, readBaselineTestFiles } from '@stainlex/surface';

import { parityCheckNumbers } from '../constants/adoption-drift.constant.js';
import {
  baselineMissingCode,
  publicSurfaceChangedCode,
} from '../constants/parity-runner.constant.js';
import { skippedTestRules } from '../constants/skipped-test-rules.constant.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { ParityTargetUnsupportedException } from '../exceptions/parity-target-unsupported.exception.js';
import type { IParityCheckRequest } from '../interfaces/i-parity-check-request.js';
import type { IParityComparison } from '../interfaces/i-parity-comparison.js';
import type { IParityDifference } from '../interfaces/i-parity-difference.js';
import type { IParityFixtureRequest } from '../interfaces/i-parity-fixture-request.js';
import type { IParityResult } from '../interfaces/i-parity-result.js';
import type { IParityRunnerParts } from '../interfaces/i-parity-runner-parts.js';
import type { IParityCheck } from '../ports/parity-check.port.js';
import {
  hasParity,
  joinComparisons,
  toCheckOutcome,
  toNotRunDifferences,
  toNotRunOutcome,
  writeParityResult,
} from './parity-comparison.js';
import { assertRequestsRecorded, switchOnSkippedTests } from './parity-skipped-tests.js';
import { compareTestChecks } from './parity-test-checks.js';

/** The three checks, in order. */
const allChecks: readonly ParityCheckKind[] = [
  ParityCheckKind.compiledTests,
  ParityCheckKind.surface,
  ParityCheckKind.wire,
];

/**
 * The per-fixture parity runner (output parity §3–§5, M7 design §3.4): runs check 1 (the baseline's
 * tests compiled against the new SDK, then run on the mock), check 2 (the public surface diff) and
 * check 3 (the wire recordings), and implements `adopt`'s `IParityCheck`.
 *
 * @remarks
 * - **Two entry points.** `check` is `adopt`'s port: it returns differences and raises nothing,
 *   since `adopt` raises `Adoption/PublicSurfaceDrift` for each it does not accept; a check that did not run comes back
 *   as a difference, failing toward public drift. `run` is a fixture's run: it resolves the baseline
 *   ref, raises `Parity/PublicSurfaceChanged` (Error) per difference or `Parity/BaselineMissing`
 *   (Error), and writes `parity-result.json`.
 * - **Check 2 reports every surface change**, whatever a target's rules would call it: output parity
 *   §6 makes additive drift drift too. Which of them it accepts is for `adopt` to say.
 * - **Check 1's compile step comes first.** When a baseline test no longer compiles, its run on the
 *   mock and check 3 are recorded as not run: the tests cannot build against the new SDK, so running
 *   them would only report the same failure again, once per request. A stainlex rule, not a
 *   Stainless one.
 * - **One suite run serves check 1's run and check 3.** The baseline's tests run once on the
 *   baseline SDK and once on a copy of the new SDK with those tests laid over it. Failing tests on
 *   the new SDK are check 1's finding, except a test that fails on the baseline too: that is no
 *   regression, so it is listed as `failingOnBaseline` instead. What each run sent is check 3's.
 * - **Each tree runs its own SDK.** A Python tree's suite gets `PYTHONPATH` with that tree's import
 *   root first, and an import guard refuses a package that resolves outside the tree, so an
 *   installed copy can never make the two runs alike.
 * - **A baseline suite that never reaches its tests stops the run** (pytest exit 2–5, a Go package
 *   that does not build), so a broken baseline is never compared as an empty recording. A run that
 *   exits `0` having sent nothing, whose runner reports every test skipped, leaves check 3 not run
 *   (controller ruling, M7 task 635); one whose tests ran keeps the empty-recording difference.
 * - Python and Go have suites (`paritySuites`). A target with none (TypeScript) gets check 1's
 *   compile step only, through the new SDK's writer check the caller passes (`writerCheck`, M6's
 *   lint step and check-only configs). Its failures are check 1's; when it passes, checks 1 and 3
 *   are still not run, since the baseline's tests never ran on the mock. With no writer check, or
 *   for any other target, checks 1 and 3 do not run.
 */
export class ParityRunnerService implements IParityCheck {
  /**
   * @param parts - git, the compile check, the readers and surface diff, the wire services, the
   *   suites, the ports and the throwaway collector.
   */
  constructor(private readonly parts: IParityRunnerParts) {}

  /**
   * Compares two trees of one target for `adopt`.
   *
   * @param request - the target, both trees, the spec and the idempotency header.
   * @returns every difference in check order, then one per check that did not run unless checks 1 and 3
   *   found a difference, which is then why. Check 2's differences never hide such a check: `adopt`
   *   may accept them.
   * @throws WireRecordingUnavailableException when the baseline's suite does not reach its tests.
   * @throws BaselineCheckUnavailableException when a compile command cannot start or runs too long.
   * @throws SurfaceExtractionException when a reader cannot read a tree.
   */
  async check(request: IParityCheckRequest): Promise<readonly IParityDifference[]> {
    const comparison = await this.compare(request);
    const { checks, differences } = comparison;
    return differences.some(({ check }) => check !== ParityCheckKind.surface)
      ? differences
      : [...differences, ...toNotRunDifferences(checks)];
  }

  /**
   * Runs the three checks for one fixture against its baseline ref.
   *
   * @param request - the fixture, its repository and baseline ref, the new SDK, the spec, where the
   *   result goes and the collector.
   * @returns the result, also written to `request.resultPath`.
   * @throws ParityTargetUnsupportedException when no reader understands the target.
   * @throws WireRecordingUnavailableException when the baseline's suite does not reach its tests.
   * @throws GitCommandFailedException when git cannot read the repository.
   */
  async run(request: IParityFixtureRequest): Promise<IParityResult> {
    if (!this.parts.readers.some(({ target }) => target === request.target)) {
      throw new ParityTargetUnsupportedException(request.target);
    }
    const baselineRevision = await this.resolveBaseline(request);
    if (baselineRevision === null) {
      const comparison = this.toNotRunComparison(
        allChecks,
        `the baseline ref ${request.baselineRef} is missing`,
      );
      return this.finish(request, null, comparison);
    }
    return this.withBaseline(request, baselineRevision, async (baselineDirectory) =>
      this.finish(request, baselineRevision, await this.compare({ ...request, baselineDirectory })),
    );
  }

  /**
   * Records what the baseline's skipped mock tests send (F46, T3): a separate recording beside
   * `run`'s, whose check 1 stays on the tests as the baseline has them. The tests are switched on in
   * the scratch copies alone, and run on both SDKs.
   *
   * @param request - the fixture, as `run` takes it, with a result path of its own.
   * @returns checks 1 and 3 on the switched-on tests, with the baseline's request count, also
   *   written to `request.resultPath`. A test that fails on both SDKs is no difference.
   * @throws ParityTargetUnsupportedException when the target has no reader or no skip rule.
   * @throws WireRecordingUnavailableException when no test was skipped, or the switched-on tests
   *   sent nothing: an empty recording is never a pass.
   * @throws RevisionNotFoundException when the repository has no such baseline ref.
   */
  async recordSkippedTests(request: IParityFixtureRequest): Promise<IParityResult> {
    const reader = this.parts.readers.find(({ target }) => target === request.target);
    const rule = skippedTestRules.find(({ target }) => target === request.target);
    if (reader === undefined || rule === undefined) {
      throw new ParityTargetUnsupportedException(request.target);
    }
    const baselineRevision = await this.parts.gitRepositoryService.resolveRevision(
      request.repositoryPath,
      request.baselineRef,
    );
    return this.withBaseline(request, baselineRevision, async (baselineDirectory) => {
      const files = await readBaselineTestFiles(baselineDirectory, reader.baselineTests);
      const comparison = await compareTestChecks(
        this.parts,
        { ...request, baselineDirectory },
        reader,
        await switchOnSkippedTests(baselineDirectory, files, rule),
      );
      assertRequestsRecorded(comparison);
      return this.finish(request, baselineRevision, comparison);
    });
  }

  /**
   * Runs work on a scratch copy of a baseline, which is removed on every path.
   *
   * @param request - the repository.
   * @param baselineRevision - the baseline's commit.
   * @param use - the work, given the copy's path.
   * @returns what the work returns.
   */
  private async withBaseline(
    request: IParityFixtureRequest,
    baselineRevision: string,
    use: (baselineDirectory: string) => Promise<IParityResult>,
  ): Promise<IParityResult> {
    const baselineDirectory = await mkdtemp(join(tmpdir(), 'stainlex-parity-baseline-'));
    try {
      const { gitRepositoryService } = this.parts;
      await gitRepositoryService.archiveRevision(
        request.repositoryPath,
        baselineRevision,
        baselineDirectory,
      );
      return await use(baselineDirectory);
    } finally {
      await rm(baselineDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Resolves a fixture's baseline ref.
   *
   * @param request - the repository and the ref.
   * @returns the commit, or `null` when the repository has no such ref.
   */
  private async resolveBaseline(request: IParityFixtureRequest): Promise<string | null> {
    try {
      return await this.parts.gitRepositoryService.resolveRevision(
        request.repositoryPath,
        request.baselineRef,
      );
    } catch (error) {
      if (error instanceof RevisionNotFoundException) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Raises a fixture's diagnostics, then builds and writes its result.
   *
   * @param request - the fixture, the result path and the collector.
   * @param baselineRevision - the baseline's commit, or `null` when the ref is missing.
   * @param comparison - what the checks found.
   * @returns the result.
   */
  private async finish(
    request: IParityFixtureRequest,
    baselineRevision: string | null,
    comparison: IParityComparison,
  ): Promise<IParityResult> {
    if (baselineRevision === null || comparison.checkedFiles.length === 0) {
      const what = baselineRevision === null ? 'its ref' : 'its tests';
      this.raise(
        request,
        baselineMissingCode,
        `The ${request.target} parity baseline ${request.baselineRef} of ${request.fixture} cannot be built: ${what} cannot be found.`,
      );
    }
    for (const { check, subject, detail } of comparison.differences) {
      this.raise(
        request,
        publicSurfaceChangedCode,
        `Parity check ${String(parityCheckNumbers[check])} (${check}) finds a difference in the ${request.target} SDK of ${request.fixture} at ${subject}: ${detail}.`,
      );
    }
    const result: IParityResult = {
      fixture: request.fixture,
      target: request.target,
      baselineRef: request.baselineRef,
      baselineRevision,
      hasParity: hasParity(comparison),
      ...comparison,
    };
    await writeParityResult(request.resultPath, result);
    return result;
  }

  /**
   * Raises one Error for a fixture's target.
   *
   * @param request - the target and the collector.
   * @param code - `Parity/PublicSurfaceChanged` or `Parity/BaselineMissing`.
   * @param message - the message.
   */
  private raise(request: IParityFixtureRequest, code: string, message: string): void {
    request.collector.add({
      code,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: null },
      target: request.target,
      fix: null,
    });
  }

  /**
   * Runs the three checks on two trees.
   *
   * @param request - the target, both trees, the spec and the idempotency header.
   * @returns what they found, in check order.
   */
  private async compare(request: IParityCheckRequest): Promise<IParityComparison> {
    const reader = this.parts.readers.find(({ target }) => target === request.target);
    if (reader === undefined) {
      return this.toNotRunComparison(
        allChecks,
        `no surface reader understands the ${request.target} target`,
      );
    }
    const [baselineSurface, headSurface] = await Promise.all([
      reader.read(request.baselineDirectory),
      reader.read(request.headDirectory),
    ]);
    const surfaceDifferences = this.parts.surfaceDiffService
      .diff(baselineSurface, headSurface)
      .map((change) => ({
        check: ParityCheckKind.surface,
        subject: change.path,
        detail: describeSurfaceChange(change),
      }));
    const files = await readBaselineTestFiles(request.baselineDirectory, reader.baselineTests);
    return joinComparisons([
      await compareTestChecks(this.parts, request, reader, files),
      {
        checks: [toCheckOutcome(ParityCheckKind.surface, surfaceDifferences)],
        differences: surfaceDifferences,
        checkedFiles: [],
        failingOnBaseline: [],
      },
    ]);
  }

  /**
   * Builds the comparison of checks that did not run.
   *
   * @param checks - the checks.
   * @param reason - why, ending without a full stop.
   * @returns their outcomes, no difference and no checked file.
   */
  private toNotRunComparison(
    checks: readonly ParityCheckKind[],
    reason: string,
  ): IParityComparison {
    return {
      checks: checks.map((check) => toNotRunOutcome(check, reason)),
      differences: [],
      checkedFiles: [],
      failingOnBaseline: [],
    };
  }
}
