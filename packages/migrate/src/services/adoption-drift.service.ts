import { readFile, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { releaseManagedPaths } from '@stainlex/repo';
import {
  describeSurfaceChange,
  type ISurfaceChange,
  SurfaceExtractionException,
} from '@stainlex/surface';
import type { IFormatter } from '@stainlex/writer-kit';

import {
  acceptedDriftGuideUrl,
  acceptedSurfaceDriftCode,
} from '../constants/accepted-drift.constant.js';
import {
  listedPathLimit,
  parityCheckNumbers,
  publicSurfaceDriftCode,
  scaffoldingPathPrefixes,
  scaffoldingPaths,
  sourceSyntaxByExtension,
} from '../constants/adoption-drift.constant.js';
import {
  scratchBaselineDirectoryName,
  scratchDataDirectory,
  scratchRegeneratedDirectoryName,
} from '../constants/adoption-workspace.constant.js';
import { DriftClass } from '../enums/drift-class.enum.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import type { IAcceptedSurfaceChange } from '../interfaces/i-accepted-surface-change.js';
import type { IAdoptionDrift } from '../interfaces/i-adoption-drift.js';
import type { IAdoptionDriftParts } from '../interfaces/i-adoption-drift-parts.js';
import type { IAdoptionDriftRequest } from '../interfaces/i-adoption-drift-request.js';
import type { IClassifiedDriftPath } from '../interfaces/i-classified-drift-path.js';
import type { IDriftComparison } from '../interfaces/i-drift-comparison.js';
import type { IParityDifference } from '../interfaces/i-parity-difference.js';
import type { ISurfaceDriftJudgement } from '../interfaces/i-surface-drift-judgement.js';
import { groupAcceptedChanges } from './accepted-drift-text.js';
import { normaliseCosmetics } from './adoption-drift-text.js';

/**
 * Decodes UTF-8 that must be valid and keeps a byte order mark as text, so two files that differ
 * only in invalid bytes or a mark are never read as equal.
 */
const strictUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Decodes a file's bytes as strict UTF-8.
 *
 * @param bytes - the file's bytes.
 * @returns the text, or `null` when the bytes are not valid UTF-8: such a file is never cosmetic.
 */
function decodeStrictly(bytes: Uint8Array): string | null {
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

/** The fix every `Adoption/PublicSurfaceDrift` carries (repo adoption §4 step 3). */
const publicDriftFix =
  'Fix the stainlex bug or the config, or add a compatibility shim: no flag accepts a difference of this kind.';

/** The fix `Adoption/AcceptedSurfaceDrift` carries when a kind can break code (D279). */
const acceptedDriftFix = `Read them, and name the ones that can break code in the notes of your first release: ${acceptedDriftGuideUrl}`;

/**
 * Step 4 of `stainlex adopt` (F46, M7 design §3.3, repo adoption §4 step 3): classifies the
 * generator drift D = diff(G0, T1) in the scratch clone, failing toward public.
 *
 * @remarks
 * - **The two sides.** G0's tree is written under the clone's `.git/stainlex/baseline/` and a copy
 *   of T1 under `.git/stainlex/regenerated/`, and G0's own manifest version is written into the
 *   release-managed paths of both (coordinator ruling): release state is never generator drift, so
 *   a path the two copies hold byte for byte alike is left out. A version literal anywhere else
 *   still counts. Everything below reads the two copies; T1 in the working tree is never touched.
 * - **Public surface first.** The target's `ISurfaceReader` reads both sides, and
 *   `AcceptedDriftService` parts the changes: what the target's compatibility rules judge no break,
 *   and the kinds of the owner's rulings D277 and D279, are accepted and raised as one
 *   `Adoption/AcceptedSurfaceDrift` that counts them; every other change raises
 *   `Adoption/PublicSurfaceDrift` (Error) at its symbol. A surface that cannot be compared (no
 *   reader, or one that cannot read a side) raises the Error too.
 * - **Then each changed path, by file.** Scaffolding by path; else cosmetic when both sides are
 *   equal once formatted, comments removed and import runs sorted; else internal. A file has one
 *   class for all its hunks, because a reordered import splits into hunks that are each not
 *   cosmetic; a stainlex-own choice (UNCONFIRMED) that only ever makes a hunk's class stricter.
 * - **Internal needs parity.** When any path is internal, parity checks 1–3 run through
 *   `IParityCheck` on G0's tree against T1's. Any difference, a wire difference included, makes
 *   every internal path public and raises `Adoption/PublicSurfaceDrift` once per difference,
 *   except a check 2 difference at a symbol the surface step already raised: one item, one finding.
 *   A check 2 difference that the surface step accepted is no difference here.
 *   When the surface step could not compare the surfaces, the drift is already public and parity
 *   is not run, since it would read the same unreadable surface (task 628-W).
 * - **Release state is never drift.** `CHANGELOG.md` and `.release-please-manifest.json`
 *   (`releaseManagedPaths`) are never classed, even when G0 has no manifest and T1 carries N0's.
 * - "The key that produced it" (M7 design) is not named: emitted code carries no trace of the
 *   config key a symbol came from.
 * - Git runs in the scratch clone only (P5). Paths are visited in ordinal order (P3).
 */
export class AdoptionDriftService {
  /**
   * @param parts - git, the surface readers, the judge of their differences and the parity check.
   */
  constructor(private readonly parts: IAdoptionDriftParts) {}

  /**
   * Classifies the drift between G0 and the T1 written over it.
   *
   * @param request - the clone, G0, the target, its formatter and the collector.
   * @returns the surface changes, every changed path's class and the parity differences.
   * @throws GitCommandFailedException when git cannot read the clone.
   */
  async classify(request: IAdoptionDriftRequest): Promise<IAdoptionDrift> {
    const comparison = await this.writeComparison(request);
    const judgement = await this.compareSurfaces(request, comparison);
    const { accepted, refused } = judgement ?? { accepted: [], refused: [] };
    const paths = await this.classifyPaths(request, comparison);
    const internalPaths = paths.filter(({ driftClass }) => driftClass === DriftClass.internal);
    // A surface that cannot be compared is already public: parity would read it again and fail.
    const foundDifferences =
      internalPaths.length === 0 || judgement === null
        ? []
        : await this.parts.parityCheck.check({
            target: request.target,
            baselineDirectory: comparison.baselineDirectory,
            headDirectory: comparison.regeneratedDirectory,
            specPath: request.specPath,
            idempotencyHeader: request.idempotencyHeader,
            writerCheck: request.writerCheck,
            // adopt does not install the baseline's TypeScript test toolchain yet (carry: 636+).
            testToolchain: null,
          });
    const acceptedSymbols = accepted.map(({ path }) => path);
    const parityDifferences = foundDifferences.filter(
      ({ check, subject }) =>
        check !== ParityCheckKind.surface || !acceptedSymbols.includes(subject),
    );
    const raisedSymbols = refused.map(({ path }) => path);
    this.raiseParityDifferences(request, parityDifferences, internalPaths, raisedSymbols);
    return {
      surfaceChanges: refused,
      acceptedChanges: accepted,
      paths: paths.map((entry) =>
        entry.driftClass === DriftClass.internal && parityDifferences.length > 0
          ? { path: entry.path, driftClass: DriftClass.publicSurface }
          : entry,
      ),
      parityDifferences,
      hasPublicDrift: judgement === null || refused.length > 0 || parityDifferences.length > 0,
    };
  }

  /**
   * Writes the two sides the drift is read from, inside the clone's `.git/stainlex/`: G0's tree,
   * and a copy of T1's working tree, each with G0's manifest version in its release-managed paths.
   *
   * @param request - the clone, its layout and the collector.
   * @returns G0 and the two trees.
   */
  private async writeComparison(request: IAdoptionDriftRequest): Promise<IDriftComparison> {
    const { clonePath, layout } = request;
    const { gitRepositoryService, adoptionReleasePathService } = this.parts;
    const scratch = join(clonePath, ...scratchDataDirectory);
    const comparison: IDriftComparison = {
      generatedCommit: await gitRepositoryService.resolveRevision(clonePath, layout.generatedRef),
      baselineDirectory: join(scratch, scratchBaselineDirectoryName),
      regeneratedDirectory: join(scratch, scratchRegeneratedDirectoryName),
    };
    const { baselineDirectory, regeneratedDirectory } = comparison;
    await rm(baselineDirectory, { recursive: true, force: true });
    await rm(regeneratedDirectory, { recursive: true, force: true });
    await gitRepositoryService.archiveRevision(
      clonePath,
      comparison.generatedCommit,
      baselineDirectory,
    );
    // Only what staging T1 would commit, so the two sides hold the same kind of files.
    await gitRepositoryService.clones.archiveWorkingTree(
      clonePath,
      comparison.generatedCommit,
      regeneratedDirectory,
    );
    await adoptionReleasePathService.writeGeneratedVersion(
      { repositoryPath: clonePath, layout, collector: request.collector },
      [baselineDirectory, regeneratedDirectory],
    );
    return comparison;
  }

  /**
   * Classes every path D changes, leaving out one whose two sides are alike once both carry G0's
   * version, and the changelog and manifest (`releaseManagedPaths`): their only difference is
   * release state.
   *
   * @param request - the clone and the formatter.
   * @param comparison - G0 and the two trees.
   * @returns each path with its class before the parity checks, in ordinal order.
   */
  private async classifyPaths(
    request: IAdoptionDriftRequest,
    comparison: IDriftComparison,
  ): Promise<IClassifiedDriftPath[]> {
    const changedPaths = await this.parts.gitRepositoryService.clones.listChangedPaths(
      request.clonePath,
      comparison.generatedCommit,
    );
    const paths: IClassifiedDriftPath[] = [];
    // Release state is never generator drift (repo adoption §4): T1 carries N0's manifest even
    // when G0 has none, and keeps G0's changelog.
    for (const path of changedPaths.filter((changed) => !releaseManagedPaths.includes(changed))) {
      const [before, after] = await Promise.all([
        readFile(join(comparison.baselineDirectory, path)).catch(() => null),
        readFile(join(comparison.regeneratedDirectory, path)).catch(() => null),
      ]);
      if (before === null || after === null || !before.equals(after)) {
        paths.push({ path, driftClass: await this.classifyPath(request, comparison, path) });
      }
    }
    return paths;
  }

  /**
   * Reads G0's and T1's public surfaces and raises each change between them that is not accepted,
   * and the accepted ones as one finding.
   *
   * @param request - the target and the collector.
   * @param comparison - the two trees.
   * @returns the changes, or `null` when the surfaces cannot be compared (also raised).
   */
  private async compareSurfaces(
    request: IAdoptionDriftRequest,
    comparison: IDriftComparison,
  ): Promise<ISurfaceDriftJudgement | null> {
    const { target } = request;
    const reader = this.parts.readers.find((candidate) => candidate.target === target);
    if (reader === undefined) {
      this.raiseUnreadable(
        request,
        `stainlex cannot read the public surface of the ${target} target yet, so it cannot adopt its repository`,
      );
      return null;
    }
    try {
      const base = await reader.read(comparison.baselineDirectory);
      const head = await reader.read(comparison.regeneratedDirectory);
      const judgement = this.parts.acceptedDriftService.judge(base, head);
      this.raiseJudgement(request, judgement);
      return judgement;
    } catch (error) {
      if (!(error instanceof SurfaceExtractionException)) {
        throw error;
      }
      this.raiseUnreadable(request, error.message);
      return null;
    }
  }

  /**
   * Raises what the judge found.
   *
   * @param request - the target and the collector.
   * @param judgement - the refused and the accepted changes.
   */
  private raiseJudgement(
    request: IAdoptionDriftRequest,
    { refused, accepted }: ISurfaceDriftJudgement,
  ): void {
    this.raiseSurfaceChanges(request, refused);
    this.raiseAcceptedChanges(request, accepted);
  }

  /**
   * Raises one `Adoption/PublicSurfaceDrift` per refused surface change, at its symbol.
   *
   * @param request - the target and the collector.
   * @param changes - the changes that are not accepted.
   */
  private raiseSurfaceChanges(
    request: IAdoptionDriftRequest,
    changes: readonly ISurfaceChange[],
  ): void {
    for (const change of changes) {
      const message = `Generator drift changes the ${request.target} SDK's public surface: ${describeSurfaceChange(change)} between G0 and T1.`;
      this.raise(request, message, change.path);
    }
  }

  /**
   * Raises the accepted surface changes as one `Adoption/AcceptedSurfaceDrift`: how many, how many can
   * break code, and where they are listed. A Warning when any can, else a Note.
   *
   * @param request - the target and the collector.
   * @param changes - the accepted changes; nothing is raised for none.
   */
  private raiseAcceptedChanges(
    request: IAdoptionDriftRequest,
    changes: readonly IAcceptedSurfaceChange[],
  ): void {
    if (changes.length === 0) {
      return;
    }
    const { target } = request;
    const rareCount = groupAcceptedChanges(changes)
      .filter(({ canBreakCode }) => canBreakCode)
      .reduce((total, { items }) => total + items.length, 0);
    const consequence =
      rareCount === 0
        ? 'none of them breaks code'
        : `${String(rareCount)} of them can break code in a rare way`;
    request.collector.add({
      code: acceptedSurfaceDriftCode,
      severity: rareCount === 0 ? DiagnosticSeverity.note : DiagnosticSeverity.warning,
      message: `${String(changes.length)} difference(s) in the ${target} SDK's public surface between G0 and T1 are accepted, and ${consequence}. The report lists each one by kind under "Accepted differences", and so does the pull request that --push opens.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: rareCount === 0 ? null : acceptedDriftFix,
    });
  }

  /**
   * Classes one changed path as scaffolding, cosmetic or internal.
   *
   * @param request - the formatter.
   * @param comparison - the two trees.
   * @param path - the repo-relative path.
   * @returns its class before the parity checks.
   */
  private async classifyPath(
    request: IAdoptionDriftRequest,
    comparison: IDriftComparison,
    path: string,
  ): Promise<DriftClass> {
    const isScaffolding =
      scaffoldingPaths.includes(path) ||
      scaffoldingPathPrefixes.some((prefix) => path.startsWith(prefix));
    if (isScaffolding) {
      return DriftClass.scaffolding;
    }
    const [before, after] = await Promise.all([
      this.normalise(comparison.baselineDirectory, path, request.formatter),
      this.normalise(comparison.regeneratedDirectory, path, request.formatter),
    ]);
    return before !== null && before === after ? DriftClass.cosmetic : DriftClass.internal;
  }

  /**
   * Writes one side of a file in its cosmetic form.
   *
   * @param directory - the tree the file is read from.
   * @param path - the repo-relative path.
   * @param formatter - the target's formatter, or `null`.
   * @returns the normalised text, or `null` when the file is absent, of a language with no cosmetic
   *   rules, refused by the formatter, or not understood: such a file is never cosmetic.
   */
  private async normalise(
    directory: string,
    path: string,
    formatter: IFormatter | null,
  ): Promise<string | null> {
    const syntax = sourceSyntaxByExtension.get(extname(path));
    const bytes = await readFile(join(directory, path)).catch(() => null);
    const content = bytes === null ? null : decodeStrictly(bytes);
    if (syntax === undefined || content === null) {
      return null;
    }
    // Any refusal means the file cannot be shown to be cosmetic; it then stays internal, the
    // stricter class, so nothing is accepted that was not proven.
    const formatted =
      formatter === null
        ? content
        : await formatter.format({ path, content }).then(
            (file) => file.content,
            () => null,
          );
    return formatted === null ? null : normaliseCosmetics(formatted, syntax);
  }

  /**
   * Raises one `Adoption/PublicSurfaceDrift` per parity difference, naming the first
   * {@link listedPathLimit} internal paths it makes public and counting the rest.
   *
   * @param request - the target and the collector.
   * @param differences - what the parity checks found.
   * @param internalPaths - the paths classed internal.
   * @param raisedSymbols - the symbols {@link raiseSurfaceChanges} already raised. A check 2
   *   difference at one of them is the same item found again, so it is kept in the result but not
   *   raised a second time (coordinator ruling, task 628 fix round 1).
   */
  private raiseParityDifferences(
    request: IAdoptionDriftRequest,
    differences: readonly IParityDifference[],
    internalPaths: readonly IClassifiedDriftPath[],
    raisedSymbols: readonly string[],
  ): void {
    const listed = internalPaths.slice(0, listedPathLimit).map(({ path }) => path);
    const unlisted = internalPaths.length - listed.length;
    const pathList = `${listed.join(', ')}${unlisted > 0 ? `, and ${String(unlisted)} more` : ''}`;
    const unraised = differences.filter(
      ({ check, subject }) => check !== ParityCheckKind.surface || !raisedSymbols.includes(subject),
    );
    for (const { check, subject, detail } of unraised) {
      const message = `Parity check ${String(parityCheckNumbers[check])} (${check}) finds a difference in the ${request.target} SDK at ${subject}: ${detail}. So the internal drift in ${pathList} is public.`;
      this.raise(request, message, null);
    }
  }

  /**
   * Raises the drift public because the surfaces cannot be compared.
   *
   * @param request - the target and the collector.
   * @param reason - why, ending without a full stop.
   */
  private raiseUnreadable(request: IAdoptionDriftRequest, reason: string): void {
    const message = `The ${request.target} SDK's public surface cannot be compared between G0 and T1, so the drift is public: ${reason.replace(/\.$/, '')}.`;
    this.raise(request, message, null);
  }

  /**
   * Raises one `Adoption/PublicSurfaceDrift` (Error) for the request's target.
   *
   * @param request - the target and the collector.
   * @param message - the sentence.
   * @param symbol - the surface symbol it is about, or `null`.
   */
  private raise(request: IAdoptionDriftRequest, message: string, symbol: string | null): void {
    const { target } = request;
    request.collector.add({
      code: publicSurfaceDriftCode,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: symbol === null ? null : { target, symbol } },
      target,
      fix: publicDriftFix,
    });
  }
}
