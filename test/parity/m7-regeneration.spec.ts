import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { releaseManagedPaths } from '@stainlex/repo';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isScalar, isSeq, parseDocument } from 'yaml';

import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { buildConflictMeasurement, measureFixtureConflicts } from './d15-conflict-measurement.js';
import { countLostLines, readCustomCode } from './adoption-custom-code.js';
import {
  adoptionRegenerationFixtures,
  unadoptedFixtures,
} from './adoption-regeneration-fixtures.js';
import { readPinnedInputs } from './adoption-regeneration-baseline.js';
import { AdoptionRegenerationRepository } from './adoption-regeneration-repository.js';
import { applySpecPatches, listSpecPatchFiles } from './adoption-spec-patches.js';
import { stubCheckerVenv, stubSeededPyright } from './adoption-python-toolchain.js';
import { AdoptionBaseline } from './enums/adoption-baseline.enum.js';
import { fixtureMatrix } from './fixture-matrix.js';
import type { IAdoptionCliRun } from './interfaces/i-adoption-cli-run.js';
import type { IAdoptionInputs } from './interfaces/i-adoption-inputs.js';
import type { IAdoptionRegenerationFixture } from './interfaces/i-adoption-regeneration-fixture.js';
import type { IFixtureConflictMeasurement } from './interfaces/i-fixture-conflict-measurement.js';
import type { IAdoptionRegeneration } from './interfaces/i-adoption-regeneration.js';
import type { ICustomCodeDiff } from './interfaces/i-custom-code-diff.js';
import type { IExpectedRefusingCode } from './interfaces/i-expected-refusing-code.js';
import type { ISpecPatchVariant } from './interfaces/i-spec-patch-variant.js';
import { repositoryRoot, writeResultFile } from './parity-run-support.js';
import { moduleCache } from '../../tools/lib/go-environment.mjs';

/**
 * Task 641 (M7, F37/F46 success metric): on every adoption fixture whose target builds, the real
 * `stainlex adopt --push` against the scripted GitHub API (localhost only), then 10 regenerations
 * through M6's `build --integrate --push` chain (run by the action's `build` mode, whose GitHub
 * review host opens each conflict review as a pull request: ruling G3), each from the pinned inputs
 * plus the first N committed synthetic spec patches (`test/fixtures/adoption/spec-patches`). After
 * each, `generated..next` must still carry every custom line (0 lost, 0 added) and equal, outside
 * release-managed paths, C0 with each file a human resolved replaced by the custom side that human
 * kept (repo adoption §4). Every conflict must be a pull request on the fake; every branch move on
 * the mirror is a fast-forward, and the mirror refuses anything else.
 *
 * The layout is constructed and labelled: G0 is stainlex's own build of the pinned inputs. What a real
 * adoption of the pinned tree does, what it accepts and what refuses it, is asserted below.
 * Fixtures not adopted are listed with their reason in `adoption-regeneration-fixtures.ts`.
 */

/** One fixture's adoption, 10 regenerations and conflict reviews: several real TypeScript builds. */
const fixtureTimeoutMs = 3_600_000;

/** The code `build --integrate` raises when it opens a conflict review (F37). */
const conflictOpenedCode = 'Repo/ConflictPrOpened';

/** The code a broken invariant raises (F37). */
const customCodeChangedCode = 'Repo/CustomCodeChanged';

/** The code that fails a merge the vet found breaking the build, and the one that notes the machine's unresolved modules. */
const mergeVetFailedCode = 'Repo/MergeVetFailed';
const mergeVetEnvironmentCode = 'Repo/MergeVetEnvironment';

/** The branch a conflict review's pull request comes from (F37). */
const reviewHead = 'generated--merge-conflict';

/** Where the D15 conflict measurement is written (task 643): git-ignored, deterministic. */
const d15ResultsDirectory = join(repositoryRoot, 'test/parity/results');

/**
 * The seeded Go module cache (`pnpm seed:go`), which every `go` command stainlex runs offline reads
 * here, so what resolves never depends on the machine's own cache (P8).
 */
const seededGoModuleCache = join(repositoryRoot, moduleCache);

/** Each fixture's D15 measurement, collected as the fixtures' setups finish. */
const conflictMeasurements: IFixtureConflictMeasurement[] = [];

/**
 * The ordered run, set up once: adoption, the adoption PR's merge, an unchanged rebuild, then the 10
 * regenerations. The setup records what each step did and asserts nothing, so each `it` below checks
 * its own part of the record and fails on its own.
 */
describe.each(adoptionRegenerationFixtures)('$fixtureId: adopt and 10 regenerations', (fixture) => {
  const scratchRoot = join(repositoryRoot, 'test/parity/.tmp/m7-regeneration', fixture.fixtureId);
  const pinned = readPinnedInputs(fixture);
  const regenerations: IAdoptionRegeneration[] = [];
  let api: IScriptedGithubApi;
  let repository: AdoptionRegenerationRepository;
  let c0: ICustomCodeDiff[] = [];
  let invariantExclusions: string[] = [];
  let adoption: IAdoptionCliRun;
  let adoptionPulls: string[][] = [];
  let adoptionPullNumber = 0;
  let adoptedTips: string[] = [];
  let adoptedLostLines = -1;
  let rebuildTips: string[][] = [];
  let rebuildErrors: string[] = [];
  let rebuildPullCount = -1;
  let pingFiles: string[] = [];

  beforeAll(async () => {
    api = await startScriptedGithubApi();
    vi.stubEnv('GITHUB_API_URL', api.origin);
    vi.stubEnv('GITHUB_TOKEN', 'token');
    vi.stubEnv('GOMODCACHE', seededGoModuleCache);
    stubSeededPyright();
    await stubCheckerVenv(join(scratchRoot, 'checker'), fixture.checkerPythonMinor);
    repository = await AdoptionRegenerationRepository.create(
      join(scratchRoot, 'constructed'),
      fixture,
      api,
      AdoptionBaseline.constructed,
    );
    const [g0, n0] = repository.before;
    c0 = readCustomCode(repository.mirrorPath, g0, n0, releaseManagedPaths);
    invariantExclusions = [...releaseManagedPaths, ...readExtraFiles(repository, n0)];
    await adopt();
    await rebuildUnchanged();
    for (let index = 1; index <= listSpecPatchFiles().length; index += 1) {
      regenerations.push(
        await regenerate(index, applySpecPatches(pinned, index, fixture.specPatchVariants)),
      );
      if (index === 1) {
        // Go writes the path without its leading `/`, so the path text is matched without it.
        pingFiles = repository
          .gitMirror(['grep', '-l', 'adoption/ping', 'generated', '--'])
          .split('\n')
          .map((line) => line.replace(/^generated:/u, ''))
          .filter((path) => fixture.sourcePathPattern.test(path));
      }
    }
    recordConflictMeasurement(
      fixture.fixtureId,
      regenerations.filter(({ index }) => isBuilt(fixture, index)),
    );
  }, fixtureTimeoutMs);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await api.stop();
  });

  it('adopts the constructed layout: invariant held, one pull request, nothing forced', () => {
    const [g0, n0] = repository.before;
    const [g1Parent, nextAtAdoption] = adoptedTips;
    expect(adoption.exitCode, adoption.stderr).toBe(0);
    expect(adoption.report.invariant?.isHeld).toBe(true);
    expect(adoption.report.findings.filter(({ code }) => code.startsWith('Adoption/'))).toEqual([]);
    expect(adoptionPulls).toEqual([['open', 'stainlex/adopt', 'next']]);
    expect(g1Parent).toBe(g0);
    expect(nextAtAdoption).toBe(n0);
    const c0Paths = c0.map(({ path }) => path);
    for (const path of fixture.expectedCustomPaths) {
      expect(c0Paths).toContain(path);
    }
    // The overlay's two generated-line edits: two changed generated source files.
    expect(
      c0.filter(
        ({ path, removedLines }) =>
          fixture.sourcePathPattern.test(path) && removedLines.length === 1,
      ),
    ).toHaveLength(2);
    expect(adoptedLostLines).toBe(0);
  });

  it('commits nothing on an unchanged rebuild after adoption', () => {
    const [before, after] = rebuildTips;
    expect(rebuildErrors).toEqual([]);
    expect(after).toEqual(before);
    expect(rebuildPullCount).toBe(1);
  });

  it('loses 0 custom lines over 10 regenerations', () => {
    expect(regenerations.map(({ index }) => index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(regenerations.flatMap(({ errorMessages }) => errorMessages)).toEqual([]);
    expect(regenerations.map(({ lostLines }) => lostLines)).toEqual(new Array<number>(10).fill(0));
    expect(regenerations.map(({ addedLines }) => addedLines)).toEqual(
      new Array<number>(10).fill(0),
    );
    for (const regeneration of regenerations) {
      const label = `regeneration ${String(regeneration.index)}`;
      expect(regeneration.customCode, label).toEqual(regeneration.expectedCustomCode);
      expect(regeneration.isFastForward, label).toBe(true);
      expect(regeneration.codes, label).not.toContain(customCodeChangedCode);
      expect(regeneration.codes, label).not.toContain(mergeVetFailedCode);
      if (!isBuilt(fixture, regeneration.index)) {
        // A refused build writes nothing: neither branch moves.
        expect(countCodes(regeneration.errorCodes), label).toEqual(
          fixture.regenerationRefusal?.codes,
        );
        expect(regeneration.changedPaths, label).toEqual([]);
        expect(regeneration.isNextAdvanced, label).toBe(false);
        continue;
      }
      expect(regeneration.errorCodes, label).toEqual([]);
      expect(regeneration.changedPaths, label).not.toEqual([]);
      expect(regeneration.isNextAdvanced, label).toBe(true);
      expect(regeneration.nextTrailer, label).toBe(regeneration.generatedTip);
      // A git conflict opens its review before any pick is vetted, so only the others carry the note.
      for (const unresolvedPackage of regeneration.isConflicted ? [] : fixture.unresolvedPackages) {
        expect(regeneration.environmentNotes.join('\n'), label).toContain(unresolvedPackage);
      }
    }
    expect(pingFiles).not.toEqual([]);
    expect(
      regenerations.filter(({ isConflicted }) => isConflicted).map(({ index }) => index),
    ).toEqual(fixture.conflictedRegenerations);
  });

  // A fixture none of whose regenerations conflicts shows this as skipped, not as an empty pass.
  it.skipIf(fixture.conflictedRegenerations.length === 0)('opens a PR for every conflict', () => {
    const conflicts = regenerations.filter(({ isConflicted }) => isConflicted);
    const reviews = repository.listPulls().filter(({ head }) => head.ref === reviewHead);
    for (const conflict of conflicts) {
      const label = `regeneration ${String(conflict.index)}`;
      expect(conflict.isReviewOpened, label).toBe(true);
      expect(conflict.hasForgePullRequest, label).toBe(true);
      expect(conflict.isNextHeldForReview, label).toBe(true);
      expect(conflict.resolution?.resolvedPaths ?? [], label).not.toEqual([]);
      expect(conflict.isLandingConflicted, label).toBe(false);
    }
    expect(regenerations.filter(({ isReviewOpened }) => isReviewOpened)).toHaveLength(
      conflicts.length,
    );
    expect(reviews).toHaveLength(conflicts.length);
    expect(
      reviews.every(
        ({ merged, base }) => merged === true && base.ref === 'integrated--merge-conflict',
      ),
    ).toBe(true);
    // Every review landed: the branch pair is gone once the resolution reached next.
    expect(repository.hasReviewBranches()).toBe(false);
  });

  it('classes each conflicted path into exactly one class: the regenerations here', () => {
    const measurement = conflictMeasurements.find(
      ({ fixtureId }) => fixtureId === fixture.fixtureId,
    );
    const resolvedPaths = regenerations.flatMap(
      ({ resolution }) => resolution?.resolvedPaths ?? [],
    );
    expect(measurement?.regenerations).toBe(
      regenerations.filter(({ index }) => isBuilt(fixture, index)).length,
    );
    expect(measurement?.conflictedPaths.map(({ path }) => path).sort()).toEqual(
      [...resolvedPaths].sort(),
    );
    expect(Object.values(measurement?.countsByClass ?? {}).reduce((sum, n) => sum + n, 0)).toBe(
      resolvedPaths.length,
    );
    expect(measurement?.conflictedRegenerations).toEqual(
      regenerations.filter(({ isConflicted }) => isConflicted).map(({ index }) => index),
    );
    // Each fixture conflicts where its synthetic overlay was laid to: the measurement says how much.
    expect(measurement?.verdict).toBe(fixture.conflictVerdict);
  });

  it.skipIf(![4, 8, 10].every((index) => isBuilt(fixture, index)))(
    'merges patches 04, 08 and 10 cleanly beside the custom edits',
    () => {
      const editedFiles = c0
        .filter(
          ({ path, removedLines }) =>
            fixture.sourcePathPattern.test(path) && removedLines.length > 0,
        )
        .map(({ path }) => path);
      const [patch04, patch08, patch10] = [4, 8, 10].map((index) => regenerations[index - 1]);
      for (const regeneration of [patch04, patch08, patch10]) {
        expect(regeneration?.isConflicted, String(regeneration?.index)).toBe(false);
      }
      // 04 (a response field) and 10 (a deprecation) change a file that carries a custom edit, away
      // from the edited line; the pick merges and the custom line survives (the invariant above).
      // Where the writer writes no operation deprecation (Python and Go, observed), 10 changes no
      // source file.
      expect(patch04?.changedPaths.filter((path) => editedFiles.includes(path))).not.toEqual([]);
      if (fixture.isOperationDeprecationWritten === true) {
        expect(patch10?.changedPaths.filter((path) => editedFiles.includes(path))).not.toEqual([]);
      } else {
        expect(
          patch10?.changedPaths.filter((path) => fixture.sourcePathPattern.test(path)),
        ).toEqual([]);
      }
      // 08 changes the anchor operation's description: where the writer writes it, a source file
      // changes and still merges; where it does not (TypeScript, observed), no source file changes.
      expect(patch08?.changedPaths.some((path) => fixture.sourcePathPattern.test(path))).toBe(
        fixture.isOperationDescriptionWritten,
      );
    },
  );

  /**
   * Setup step: runs `stainlex adopt --push`, records it, and merges the adoption pull request.
   */
  async function adopt(): Promise<void> {
    adoption = await repository.adopt();
    const pulls = repository.listPulls();
    adoptionPulls = pulls.map(({ state, head, base }) => [state, head.ref, base.ref]);
    adoptionPullNumber = pulls[0]?.number ?? 0;
    const g1 = repository.readMirrorTip('generated') ?? '';
    adoptedTips = [repository.gitMirror(['rev-parse', `${g1}^`]), readTips(repository)[1] ?? ''];
    adoptedLostLines = countLostLines(
      c0,
      readCustomCode(repository.mirrorPath, g1, 'stainlex/adopt', releaseManagedPaths),
    );
    repository.mergeAdoption(adoptionPullNumber);
  }

  /**
   * Setup step: rebuilds the pinned inputs once after adoption and records the tips around it.
   */
  async function rebuildUnchanged(): Promise<void> {
    const before = readTips(repository);
    const outcome = await repository.integrate(pinned);
    rebuildTips = [before, readTips(repository)];
    rebuildErrors = outcome.error === null ? [] : [outcome.error.message];
    rebuildPullCount = repository.listPulls().length;
  }

  /**
   * Setup step: runs one regeneration. When it opens a conflict review, the review is resolved
   * keeping the custom side and merged, and a build of the same inputs lands it; the custom code is
   * then measured on the integrated mirror.
   *
   * @param index - its number.
   * @param inputs - the patched spec and config.
   * @returns its record.
   */
  async function regenerate(
    index: number,
    inputs: IAdoptionInputs,
  ): Promise<IAdoptionRegeneration> {
    const before = readTips(repository);
    const outcome = await repository.integrate(inputs);
    const after = readTips(repository);
    const codes = outcome.diagnostics.map(({ code }) => code);
    const errorCodes = outcome.diagnostics
      .filter(({ severity }) => isFailing(severity))
      .map(({ code }) => code);
    const isConflicted = codes.includes(conflictOpenedCode);
    const isReviewOpened = repository.hasReviewBranches();
    const hasForgePullRequest = repository
      .listPulls()
      .some(({ state, head }) => state === 'open' && head.ref === reviewHead);
    const resolution = isConflicted ? repository.resolveReview(index, invariantExclusions) : null;
    const landing = resolution === null ? null : await repository.integrate(inputs);
    const integrated = readTips(repository);
    return {
      index,
      codes,
      errorCodes,
      environmentNotes: [outcome, landing]
        .flatMap((build) => build?.diagnostics ?? [])
        .filter(({ code }) => code === mergeVetEnvironmentCode)
        .map(({ message }) => message),
      errorMessages: [outcome.error, landing?.error ?? null].flatMap((error) =>
        error === null ? [] : [error.message],
      ),
      changedPaths: listChangedPaths(before[0] ?? '', after[0] ?? ''),
      isConflicted,
      isReviewOpened,
      hasForgePullRequest,
      isNextHeldForReview: !isConflicted || after[1] === before[1],
      resolution,
      isLandingConflicted:
        landing?.diagnostics.some(({ code }) => code === conflictOpenedCode) ?? false,
      isFastForward: isFastForward(before, after) && isFastForward(after, integrated),
      isNextAdvanced: integrated[1] !== before[1],
      nextTrailer: readGeneratedCommitTrailer(integrated[1] ?? ''),
      generatedTip: integrated[0] ?? '',
      ...measureCustomCode(),
      expectedCustomCode: expectCustomCode(resolution === null ? [] : resolution.keptCustomCode),
    };
  }

  /**
   * Measures `generated..next` on the mirror against C0.
   *
   * @returns the lost and added lines, and the custom code outside the invariant's exclusions.
   */
  function measureCustomCode(): Pick<
    IAdoptionRegeneration,
    'lostLines' | 'addedLines' | 'customCode'
  > {
    const now = readCustomCode(repository.mirrorPath, 'generated', 'next', releaseManagedPaths);
    return {
      lostLines: countLostLines(c0, now),
      addedLines: countLostLines(now, c0),
      customCode: readCustomCode(repository.mirrorPath, 'generated', 'next', invariantExclusions),
    };
  }

  /**
   * Builds what `generated..next` must be after a regeneration: C0 outside the invariant's
   * exclusions, with each file a human resolved so far replaced by the custom code they kept.
   *
   * @param keptNow - the custom code kept in this regeneration's review, if any.
   * @returns the expected custom code, sorted by path.
   */
  function expectCustomCode(keptNow: readonly ICustomCodeDiff[]): ICustomCodeDiff[] {
    const kept = new Map<string, ICustomCodeDiff>();
    for (const diff of [
      ...regenerations.flatMap(({ resolution }) => resolution?.keptCustomCode ?? []),
      ...keptNow,
    ]) {
      kept.set(diff.path, diff);
    }
    return c0
      .filter(({ path }) => !invariantExclusions.includes(path))
      .map((diff) => kept.get(diff.path) ?? diff);
  }

  /**
   * Lists the paths `generated` changed between two tips on the mirror.
   *
   * @param from - the earlier tip.
   * @param to - the later tip.
   * @returns the paths, or none when the tip did not move.
   */
  function listChangedPaths(from: string, to: string): string[] {
    return from === to
      ? []
      : repository
          .gitMirror(['diff', '--name-only', from, to])
          .split('\n')
          .filter((path) => path !== '');
  }

  /**
   * Tells whether every branch that moved on the mirror moved by a fast-forward.
   *
   * @param before - `generated` and `next` before.
   * @param after - and after.
   * @returns whether both did.
   */
  function isFastForward(before: readonly string[], after: readonly string[]): boolean {
    return before.every((tip, position) => repository.isAncestor(tip, after[position] ?? ''));
  }

  /**
   * Reads the newest `Stainlex-Generated-Commit` trailer on a commit's first-parent history on the
   * mirror: the generated commit the integrated branch last carried (a landed review's merge commit
   * carries none itself).
   *
   * @param commit - the integrated tip.
   * @returns the trailer's value, or empty when none carries one.
   */
  function readGeneratedCommitTrailer(commit: string): string {
    const trailers = repository.gitMirror([
      'log',
      '--first-parent',
      '--format=%(trailers:key=Stainlex-Generated-Commit,valueonly)',
      commit,
    ]);
    return (
      trailers
        .split('\n')
        .find((line) => line.trim() !== '')
        ?.trim() ?? ''
    );
  }
});

describe.each(adoptionRegenerationFixtures)('$fixtureId: the pinned tree as G0', (fixture) => {
  const refusals = fixture.pinnedTreeRefusals.map(({ code, count }) => `${code} x${String(count)}`);

  it(
    refusals.length === 0
      ? 'adopts with a conflict review, which lists each accepted difference'
      : `refuses adoption (${refusals.join(', ')}), listing each accepted difference`,
    async () => {
      const api = await startScriptedGithubApi();
      vi.stubEnv('GITHUB_API_URL', api.origin);
      vi.stubEnv('GITHUB_TOKEN', 'token');
      vi.stubEnv('GOMODCACHE', seededGoModuleCache);
      stubSeededPyright();
      await stubCheckerVenv(
        join(repositoryRoot, 'test/parity/.tmp/m7-regeneration', fixture.fixtureId, 'checker'),
        fixture.checkerPythonMinor,
      );
      try {
        const real = await AdoptionRegenerationRepository.create(
          join(
            repositoryRoot,
            'test/parity/.tmp/m7-regeneration',
            fixture.fixtureId,
            'pinned-tree',
          ),
          fixture,
          api,
          AdoptionBaseline.pinnedTree,
        );
        const run = await real.adopt();

        const refusing = run.report.findings.filter(
          ({ code, severity }) => code.startsWith('Adoption/') && isFailing(severity),
        );
        const acceptedItems = run.report.drift?.acceptedItems ?? [];
        expect(
          countCodes(refusing.map(({ code }) => code)),
          refusing.map(({ message }) => message).join('\n'),
        ).toEqual(fixture.pinnedTreeRefusals);
        expect(acceptedItems.map(({ kind, items }) => [kind, items.length])).toEqual(
          fixture.pinnedTreeAcceptedCounts,
        );
        expect(
          run.report.findings.filter(({ code }) => code === 'Adoption/AcceptedSurfaceDrift'),
        ).toHaveLength(acceptedItems.length === 0 ? 0 : 1);
        if (refusals.length > 0) {
          expect(run.exitCode).toBe(1);
          expect(real.readMirrorTip('generated')).toBe(real.before[0]);
          expect(real.listPulls()).toEqual([]);
          return;
        }
        expect(run.exitCode, run.stderr).toBe(0);
        // The pinned tree carries its owner's edits, and the drift conflicts with them: the one pull
        // request is the conflict review, and the invariant waits for its merge.
        expect(run.report.findings.map(({ code }) => code)).toContain(conflictOpenedCode);
        expect(run.report.invariant).toBeNull();
        expect(real.gitMirror(['rev-parse', 'generated^'])).toBe(real.before[0]);
        expect(real.readMirrorTip('next')).toBe(real.before[1]);
        expect(real.listPulls().map(({ head, base }) => [head.ref, base.ref])).toEqual([
          ['generated--merge-conflict', 'integrated--merge-conflict'],
        ]);
        const opened = api
          .listRecordedRequests()
          .find(({ method, path }) => method === 'POST' && path.endsWith('/pulls'));
        const body = readPullBody(opened?.bodyText ?? '{}');
        for (const item of acceptedItems.flatMap(({ items }) => items)) {
          expect(body).toContain(item);
        }
      } finally {
        vi.unstubAllEnvs();
        await api.stop();
      }
    },
    fixtureTimeoutMs,
  );
});

describe('the adoption fixtures', () => {
  it('lists every matrix row marked adopt as regenerated or not, with a reason', () => {
    const listed = [
      ...adoptionRegenerationFixtures.map(({ fixtureId }) => fixtureId),
      ...unadoptedFixtures.map(({ fixtureId }) => fixtureId),
    ].sort();
    const expected = fixtureMatrix
      .filter(({ adopt }) => adopt)
      .map(({ id }) => id)
      .sort();
    expect(listed).toEqual(expected);
    expect(unadoptedFixtures.every(({ reason, owner }) => reason !== '' && owner !== '')).toBe(
      true,
    );
  });

  it('refuses a spec patch variant that replaces no shared patch', () => {
    const variant: ISpecPatchVariant = {
      replacedFile: '07-missing.yml',
      variantFile: 'python/07-x.yml',
      reason: 'x',
    };
    expect(() => applySpecPatches({ specText: '', configText: '' }, 0, [variant])).toThrow(
      'replaces no shared patch',
    );
  });
});

/**
 * Records a fixture's D15 measurement and rewrites `d15-conflicts.json` with every fixture measured
 * so far, plus the adoption fixtures that were not regenerated.
 *
 * @param fixtureId - the fixture matrix row's id.
 * @param regenerations - its regeneration records.
 */
function recordConflictMeasurement(
  fixtureId: string,
  regenerations: readonly IAdoptionRegeneration[],
): void {
  conflictMeasurements.push(measureFixtureConflicts(fixtureId, regenerations));
  mkdirSync(d15ResultsDirectory, { recursive: true });
  writeResultFile(
    join(d15ResultsDirectory, 'd15-conflicts.json'),
    buildConflictMeasurement(conflictMeasurements, unadoptedFixtures),
  );
}

/**
 * Tells whether a fixture's regeneration builds: it comes before the first one the writer refuses.
 *
 * @param fixture - the fixture.
 * @param index - the regeneration's number.
 * @returns whether it builds.
 */
function isBuilt(fixture: IAdoptionRegenerationFixture, index: number): boolean {
  return (
    fixture.regenerationRefusal === null || index < fixture.regenerationRefusal.fromRegeneration
  );
}

/**
 * Tells whether a diagnostic's severity fails a build that fails on an Error.
 *
 * @param severity - the severity.
 * @returns whether it is an Error or a Fatal.
 */
function isFailing(severity: DiagnosticSeverity): boolean {
  return severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal;
}

/**
 * Reads `generated` and `next` on the mirror.
 *
 * @param repository - the repository.
 * @returns the two tips, in that order.
 */
function readTips(repository: AdoptionRegenerationRepository): string[] {
  return ['generated', 'next'].map((branch) => repository.readMirrorTip(branch) ?? '');
}

/**
 * Reads the `extra-files` of `release-please-config.json` at a commit: release-managed paths too.
 *
 * @param repository - the repository.
 * @param commit - the commit.
 * @returns the paths.
 */
function readExtraFiles(repository: AdoptionRegenerationRepository, commit: string): string[] {
  const extraFiles = parseDocument(
    repository.gitMirror(['show', `${commit}:release-please-config.json`]),
  ).get('extra-files');
  return isSeq(extraFiles)
    ? extraFiles.items.map((item) => String(isScalar(item) ? item.value : item))
    : [];
}

/**
 * Reads the body of a pull request from the request that opened it.
 *
 * @param requestText - the request's JSON.
 * @returns the body; empty when the request has none.
 */
function readPullBody(requestText: string): string {
  const body = parseDocument(requestText).get('body');
  return typeof body === 'string' ? body : '';
}

/**
 * Counts codes, sorted by code.
 *
 * @param codes - the codes.
 * @returns each with its count.
 */
function countCodes(codes: readonly string[]): IExpectedRefusingCode[] {
  return [...new Set(codes)]
    .sort()
    .map((code) => ({ code, count: codes.filter((each) => each === code).length }));
}
