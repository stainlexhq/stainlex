import { ParityCheckKind } from '@stainlex/migrate';
import { describe, expect, it } from 'vitest';

import { FixtureLanguage } from './enums/fixture-language.enum.js';
import { FixtureTier } from './enums/fixture-tier.enum.js';
import { fixtureMatrix } from './fixture-matrix.js';
import { goParityExpectations } from './go-parity-expectations.js';
import { goParityInputs } from './go-parity-inputs.js';
import { goParityRefusals } from './go-parity-refusals.js';
import { goParityTarget } from './go-parity-run.js';
import type { IParityExpectation } from './interfaces/i-parity-expectation.js';
import type { IParityRunOutcome } from './interfaces/i-parity-run-outcome.js';
import { skippedTestFixtures } from './skipped-test-fixtures.js';
import { pythonParityExpectations } from './python-parity-expectations.js';
import { pythonParityInputs } from './python-parity-inputs.js';
import { PreviewParityRun } from './preview-parity-run.js';
import { pythonParityTarget } from './python-parity-run.js';
import { typescriptParityExpectations } from './typescript-parity-expectations.js';
import { typescriptParityInputs } from './typescript-parity-inputs.js';
import { TypescriptParityRun } from './typescript-parity-run.js';

/** A build, the writer check's model or a seeded venv, and the checks: a few minutes at most under load. */
const fixtureTimeoutMs = 900_000;

/**
 * A Go fixture's build, then up to four cold `go` commands on two trees (vet and a compile-only test,
 * then the suite on each tree) and the surface reader: one cold `go test ./...` of hypeman-go alone
 * took 149 s with other lanes running (task 635), so each Go fixture gets twice the shared limit.
 */
const goFixtureTimeoutMs = 1_800_000;

/** The three checks, in order, as the expectations count their differences. */
const checkOrder: readonly ParityCheckKind[] = [
  ParityCheckKind.compiledTests,
  ParityCheckKind.surface,
  ParityCheckKind.wire,
];

/**
 * Counts an outcome's differences per check, in check order.
 *
 * @param outcome - the run's outcome.
 * @returns one count per check, or none when the build refused.
 */
function countDifferences(outcome: IParityRunOutcome): number[] {
  const { result } = outcome;
  if (result === null) {
    return [];
  }
  return checkOrder.map((kind) => result.differences.filter(({ check }) => check === kind).length);
}

/**
 * Finds a fixture's recorded verdict.
 *
 * @param expectations - the language's verdicts.
 * @param fixtureId - the fixture.
 * @returns its verdict.
 * @throws Error when none is recorded, so a missing verdict never reads as `undefined`.
 */
function requireExpectation<T extends IParityExpectation>(
  expectations: readonly T[],
  fixtureId: string,
): T {
  const expectation = expectations.find((candidate) => candidate.fixtureId === fixtureId);
  if (expectation === undefined) {
    throw new Error(`no parity verdict is recorded for ${fixtureId}`);
  }
  return expectation;
}

/**
 * Holds a run's outcome to its recorded verdict: the refusing codes and counts, the check statuses,
 * the differences per check, and one parity code per difference. The first three are compared as one
 * value, so a run that moves a verdict prints all of it, and a fixture's first measurement (recorded with
 * no status and no count) prints what to record.
 *
 * @param outcome - the run's outcome.
 * @param expectation - the recorded verdict.
 */
function expectRecordedVerdict(outcome: IParityRunOutcome, expectation: IParityExpectation): void {
  const refusingCodes = outcome.refusal?.refusingCodes ?? [];
  const { checkStatuses, differenceCounts } = expectation;
  expect(
    {
      refusingCodes: refusingCodes.map(({ code, count }) => ({ code, count })),
      checkStatuses: outcome.result?.checks.map(({ status }) => status) ?? [],
      differenceCounts: countDifferences(outcome),
    },
    refusingCodes.flatMap(({ messages }) => messages).join(' | '),
  ).toEqual({ refusingCodes: expectation.refusingCodes, checkStatuses, differenceCounts });
  expect(outcome.parityCodes.length).toBe(outcome.result?.differences.length ?? 0);
}

/**
 * Holds the separate recording of a fixture's skipped mock tests (F46, T3) to parity: it names the
 * requests the baseline sent, and neither check 1 nor check 3 finds a difference on them. An empty
 * recording has already thrown. Any other fixture has none.
 *
 * @param outcome - the run's outcome.
 * @param fixtureId - the fixture.
 */
function expectSkippedTestsRecorded(outcome: IParityRunOutcome, fixtureId: string): void {
  const { skippedTestsResult } = outcome;
  expect(skippedTestsResult !== undefined).toBe(skippedTestFixtures.includes(fixtureId));
  if (skippedTestsResult !== undefined) {
    const { baselineRequestCount = 0, differences, failingOnBaseline } = skippedTestsResult;
    const summary = `${String(baselineRequestCount)} requests from the baseline's switched-on tests, ${String(failingOnBaseline.length)} tests failing on both SDKs`;
    expect(baselineRequestCount, summary).toBeGreaterThan(0);
    expect(differences, summary).toEqual([]);
    expect(skippedTestsResult.hasParity, summary).toBe(true);
  }
}

/**
 * Holds a run's tier C pairing probe to its recorded outcome (2026-12-06: both OneBusAway rows pair on
 * the endpoint count and the `resource.method` set of `api.md`): a tier C row was probed and paired, any
 * other row was not probed.
 *
 * @param outcome - the run's outcome.
 * @param fixtureId - the fixture.
 */
function expectRecordedPairing(outcome: IParityRunOutcome, fixtureId: string): void {
  const isTierC = fixtureMatrix.some((row) => row.id === fixtureId && row.tier === FixtureTier.c);
  expect(outcome.pairingProbe?.paired ?? null).toBe(isTierC ? true : null);
  expect(outcome.pairingProbe?.demotionReason ?? null).toBeNull();
}

/**
 * Lists the checks a recorded verdict counts rows on, in check order.
 *
 * @param expectation - the recorded verdict.
 * @returns each check with at least one difference.
 */
function listChecksWithRows(expectation: IParityExpectation): ParityCheckKind[] {
  return checkOrder.filter((_, index) => (expectation.differenceCounts[index] ?? 0) > 0);
}

/**
 * Tells whether a recorded verdict names its own owner for a check.
 *
 * @param expectation - the recorded verdict.
 * @param check - the check.
 * @returns whether `ownersByCheck` names the check.
 */
function hasCheckOwner(expectation: IParityExpectation, check: ParityCheckKind): boolean {
  return expectation.ownersByCheck.some((checkOwner) => checkOwner.check === check);
}

describe('M7 parity owners (task 639 round 4c)', () => {
  it('names, per fixture, only checks with rows as owned apart, once each and in check order', () => {
    const expectations = [
      ...typescriptParityExpectations,
      ...pythonParityExpectations,
      ...goParityExpectations,
    ];
    const misnamed = expectations
      .filter((expectation) => {
        const named = expectation.ownersByCheck.map(({ check }) => check);
        const withRows = listChecksWithRows(expectation);
        return named.join() !== withRows.filter((check) => named.includes(check)).join();
      })
      .map(({ fixtureId }) => fixtureId);

    expect(misnamed).toEqual([]);
  });
});

/**
 * The M7 parity proof for TypeScript (task 633): the task-631 parity runner over every TypeScript row
 * of the fixture matrix, run by `pnpm test:parity`.
 *
 * Each fixture's `it` builds the new SDK from the pinned config and spec with the built CLI. A build
 * that refuses is recorded with its refusing codes. A written SDK is compared against the fixture's
 * baseline by the runner: check 1's compile step through the TypeScript writer check, then the
 * baseline's jest suite on the mock in each tree, installed offline with the baseline's own test
 * toolchain; check 2; and check 3 from that suite's recordings. The result is written to
 * `test/parity/results/typescript/<fixture>/` (git-ignored) and held to the recorded verdict.
 */
describe('M7 parity proof: TypeScript (task 633)', () => {
  it('has inputs and a recorded verdict for exactly the TypeScript rows of the fixture matrix', () => {
    const typescriptRows = fixtureMatrix
      .filter(({ language }) => language === FixtureLanguage.typescript)
      .map(({ id }) => id);

    expect(typescriptParityInputs.map(({ fixtureId }) => fixtureId)).toEqual(typescriptRows);
    expect(typescriptParityExpectations.map(({ fixtureId }) => fixtureId)).toEqual(typescriptRows);
  });

  for (const input of typescriptParityInputs) {
    it(
      `typescript: ${input.fixtureId}`,
      async () => {
        const expectation = requireExpectation(typescriptParityExpectations, input.fixtureId);

        const outcome = await new TypescriptParityRun(input).run();

        expectRecordedVerdict(outcome, expectation);
        expectSkippedTestsRecorded(outcome, input.fixtureId);
      },
      fixtureTimeoutMs,
    );
  }
});

/**
 * The M7 parity proof for Python (task 634): the task-631 parity runner over every Python row of the
 * fixture matrix that a check runs on, run by `pnpm test:parity`.
 *
 * Each fixture's `it` builds the new SDK from the pinned config and spec through core's conformance
 * build service for Python (`stainlex build` skips the preview Python writer). A build that refuses
 * is recorded with its refusing codes. A written SDK is compared against the fixture's baseline by
 * the runner on the seeded venv. The result is written to `test/parity/results/python/<fixture>/`
 * (git-ignored) and held to the recorded verdict.
 */
describe('M7 parity proof: Python (task 634)', () => {
  it('has inputs and a recorded verdict for exactly the checked Python rows of the fixture matrix', () => {
    const pythonRows = fixtureMatrix
      .filter(({ language, checks }) => language === FixtureLanguage.python && checks.length > 0)
      .map(({ id }) => id);

    expect(pythonParityInputs.map(({ fixtureId }) => fixtureId)).toEqual(pythonRows);
    expect(pythonParityExpectations.map(({ fixtureId }) => fixtureId)).toEqual(pythonRows);
  });

  for (const input of pythonParityInputs) {
    it(
      `python: ${input.fixtureId}`,
      async () => {
        const expectation = requireExpectation(pythonParityExpectations, input.fixtureId);

        const outcome = await new PreviewParityRun(input, pythonParityTarget).run();

        expectRecordedVerdict(outcome, expectation);
        expectRecordedPairing(outcome, input.fixtureId);
      },
      fixtureTimeoutMs,
    );
  }
});

/**
 * The M7 parity proof for Go (task 635): the task-631 parity runner over every Go row of the fixture
 * matrix that a check runs on, run by `pnpm test:parity`.
 *
 * Each fixture's `it` builds the new SDK from the pinned config and spec through core's conformance
 * build service for Go (`stainlex build` skips the preview Go writer). A build that refuses is
 * recorded with its refusing codes. A written SDK is compared against the fixture's baseline by the
 * runner, every `go` command offline on the seeded module cache. The result is written to
 * `test/parity/results/go/<fixture>/` (git-ignored) and held to the recorded verdict.
 */
describe('M7 parity proof: Go (task 635)', () => {
  it('has inputs and a recorded verdict for exactly the checked Go rows of the fixture matrix', () => {
    const goRows = fixtureMatrix
      .filter(({ language, checks }) => language === FixtureLanguage.go && checks.length > 0)
      .map(({ id }) => id);

    expect(goParityInputs.map(({ fixtureId }) => fixtureId)).toEqual(goRows);
    expect(goParityExpectations.map(({ fixtureId }) => fixtureId)).toEqual(goRows);
  });

  it("gives every Go fixture's refusals and each check with rows an owner and a reason (task 639 rulings)", () => {
    const unowned = goParityExpectations.flatMap((expectation) => {
      const isFixtureOwned = expectation.owner !== null && expectation.ownerReason !== null;
      const hasRefusals = expectation.refusingCodes.some(({ count }) => count > 0);
      const unownedChecks = listChecksWithRows(expectation)
        .filter((check) => !isFixtureOwned && !hasCheckOwner(expectation, check))
        .map((check) => `${expectation.fixtureId} ${check}`);
      return hasRefusals && !isFixtureOwned
        ? [`${expectation.fixtureId} refusals`, ...unownedChecks]
        : unownedChecks;
    });

    expect(unowned).toEqual([]);
  });

  for (const input of goParityInputs) {
    it(
      `go: ${input.fixtureId}`,
      async () => {
        const expectation = requireExpectation(goParityExpectations, input.fixtureId);

        const outcome = await new PreviewParityRun(input, goParityTarget).run();

        expectRecordedVerdict(outcome, expectation);
        expectSkippedTestsRecorded(outcome, input.fixtureId);
        expectRecordedPairing(outcome, input.fixtureId);
        expect(outcome.refusal?.refusingCodes.flatMap(({ messages }) => messages) ?? []).toEqual(
          goParityRefusals.get(input.fixtureId) ?? [],
        );
      },
      goFixtureTimeoutMs,
    );
  }
});
