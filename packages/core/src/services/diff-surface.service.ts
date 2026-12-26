import { join } from 'node:path';

import { resolveReleaseBranch, targetDependencies } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  CompatibilityVerdict,
  type IBaselineCheckRequest,
  type IBaselineCompileOutcome,
  type IClassifiedSurfaceChange,
  type ISurfaceChange,
  type ISurfaceReader,
  buildSurfaceBreakDiagnostic,
  SurfaceExtractionException,
} from '@stainlex/surface';
import { isSdkTargetWriter } from '@stainlex/writer-kit';

import { leaseBaselineCheckEnvironment } from './baseline-environment-lease.function.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import type { IDiffBaseline } from '../interfaces/i-diff-baseline.js';
import type { IDiffChange } from '../interfaces/i-diff-change.js';
import type { IDiffRequest } from '../interfaces/i-diff-request.js';
import type { IDiffSurfaceOutcome } from '../interfaces/i-diff-surface-outcome.js';
import type { IDiffSurfaceParts } from '../interfaces/i-diff-surface-parts.js';
import type { IDiffSurfaceRequest } from '../interfaces/i-diff-surface-request.js';
import type { IDiffTargetChanges } from '../interfaces/i-diff-target-changes.js';

/**
 * Compares the two built sides' public surfaces, target by target, and runs the baseline compile
 * check (F41; M6 design §3.1 items 3, 4 and 6).
 *
 * @remarks
 * - A target is compared when both sides wrote it and a surface reader serves it. An SDK target with no
 *   reader (the CLI) gets the `Breaking/DetectionNotRun` Warning, so the diff never reads as "nothing
 *   changed"; a target that is no SDK, as the docs site, is left out.
 * - A surface that cannot be read is the `Breaking/SurfaceUnreadable` diagnostic for that target,
 *   and the other targets are still compared.
 * - When `sdkRepositoryByTarget` is given, it alone decides each target's baseline: the target's own
 *   SDK repository, or its own base build's tests when the map does not name it, never the
 *   `--sdk-repo` repository. Without the map, `sdkRepository` serves every target, and without
 *   either, each target's own base build's tests.
 * - Only with `--breaking` does a `breaking` change become a `Breaking/SurfaceChanged` diagnostic
 *   and the compile check run. Without it the changes are listed and nothing fails.
 */
export class DiffSurfaceService {
  /**
   * @param parts - the readers, the classifier, the compile check and the commands.
   */
  constructor(private readonly parts: IDiffSurfaceParts) {}

  /**
   * Compares every target both sides wrote.
   *
   * @param surfaceRequest - the request, the two sides and the collector.
   * @returns each compared target's changes and each compile check's baseline.
   * @throws BaselineCheckUnavailableException when a check command cannot start or runs past its limit.
   * @throws ToolchainNotFoundException when a check command's toolchain is not on the machine.
   * @throws GitCommandFailedException when `--sdk-repo` is not a repository.
   */
  async compare(surfaceRequest: IDiffSurfaceRequest): Promise<IDiffSurfaceOutcome> {
    const { base, head } = surfaceRequest;
    const targets: IDiffTargetChanges[] = [];
    const baselines: IDiffBaseline[] = [];
    const sharedTargets = head.writtenTargets.filter((target) =>
      base.writtenTargets.includes(target),
    );
    const readers = sharedTargets.flatMap((target) =>
      this.findReader(target, surfaceRequest.collector),
    );
    for (const reader of readers) {
      const { target } = reader;
      const changes = await this.classifyTarget(surfaceRequest, reader);
      if (changes === null) {
        continue;
      }
      targets.push({
        target,
        changes: changes.map(({ change, verdict }) => toDiffChange(change, verdict)),
      });
      if (surfaceRequest.request.isBreaking) {
        this.raiseBreaks(surfaceRequest, target, changes);
        baselines.push(await this.checkBaseline(surfaceRequest, reader));
      }
    }
    return { targets, baselines };
  }

  /**
   * Finds a target's surface reader, and says so when it has none.
   *
   * @param target - the target.
   * @param collector - receives the Warning of a target that is not compared.
   * @returns the reader, or an empty list.
   */
  private findReader(target: string, collector: DiagnosticCollector): readonly ISurfaceReader[] {
    const readers = this.parts.readers.filter((candidate) => candidate.target === target);
    if (readers.length === 0) {
      this.reportNotCompared(target, collector);
    }
    return readers;
  }

  /**
   * Raises `Breaking/DetectionNotRun` (Warning) for an SDK target no surface reader serves.
   *
   * @param target - the target.
   * @param collector - receives the Warning.
   */
  private reportNotCompared(target: string, collector: DiagnosticCollector): void {
    const writer = this.parts.writers.find((candidate) => candidate.target === target);
    if (writer === undefined || !isSdkTargetWriter(writer)) {
      return;
    }
    const dependencies = targetDependencies.get(target) ?? [];
    collector.add({
      code: 'Breaking/DetectionNotRun',
      severity: DiagnosticSeverity.warning,
      message: `The changes of the ${target} target are not compared: stainlex cannot read its public surface yet.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix:
        dependencies.length === 0
          ? null
          : `Read the changes of the ${dependencies.join(', ')} target, which it is built on: what is removed or renamed there is removed or renamed here too. Compare its commands and flags by hand.`,
    });
  }

  /**
   * Reads both surfaces of one target and classifies the changes between them.
   *
   * @returns the classified changes, or `null` after raising `Breaking/SurfaceUnreadable` for a
   *   surface that cannot be read.
   */
  private async classifyTarget(
    { base, head, collector }: IDiffSurfaceRequest,
    reader: ISurfaceReader,
  ): Promise<readonly IClassifiedSurfaceChange[] | null> {
    try {
      const baseSurface = await reader.read(join(base.outputRoot, reader.target));
      const headSurface = await reader.read(join(head.outputRoot, reader.target));
      return this.parts.breakingClassifierService.classify(baseSurface, headSurface).changes;
    } catch (error) {
      if (!(error instanceof SurfaceExtractionException)) {
        throw error;
      }
      collector.add({
        code: 'Breaking/SurfaceUnreadable',
        severity: DiagnosticSeverity.error,
        message: `The ${reader.target} SDK's public surface cannot be read, so its changes are not compared: ${error.message}`,
        location: { spec: null, config: null, surface: null },
        target: reader.target,
        fix: null,
      });
      return null;
    }
  }

  /**
   * Raises `Breaking/SurfaceChanged` for each breaking change, located at the target's symbol so a
   * `diagnostics.ignored` entry at `<target>:<symbol>` acknowledges it (stainlex-own, UNCONFIRMED).
   */
  private raiseBreaks(
    { collector }: IDiffSurfaceRequest,
    target: string,
    changes: readonly IClassifiedSurfaceChange[],
  ): void {
    for (const { change, verdict } of changes) {
      if (verdict !== CompatibilityVerdict.breaking) {
        continue;
      }
      collector.add(buildSurfaceBreakDiagnostic(target, change));
    }
  }

  /**
   * Runs the baseline compile check of one target against the head build: with the SDK
   * repository's baseline under `--sdk-repo`, else with the base build's own generated tests.
   *
   * @remarks
   * The baseline's own run gets check-only configs built from the base model only when the baseline
   * is the base build. An SDK repository's released tree may name another package than the base
   * model (a package renamed after the release), and the base model's configs would then fail it as
   * they fail the head and excuse the break, so it runs with none: Python's and Go's builders build
   * no files anyway, and a TypeScript tree fails without them differently from the head.
   */
  private async checkBaseline(
    { request, base, head, collector }: IDiffSurfaceRequest,
    reader: ISurfaceReader,
  ): Promise<IDiffBaseline> {
    const { target } = reader;
    const repositoryPath = this.resolveSdkRepository(request, target);
    const lease = await leaseBaselineCheckEnvironment(
      {
        parts: this.parts,
        target,
        sdkPath: join(head.outputRoot, target),
        isOffline: request.isOffline ?? false,
      },
      collector,
    );
    try {
      if (lease.state === CheckEnvironmentState.unavailable) {
        return { target, baselineRevision: null, checkedFiles: [] };
      }
      const checkRequest: IBaselineCheckRequest = {
        target,
        reader,
        newOutputDirectory: join(head.outputRoot, target),
        buildConfigFiles: this.parts.createConfigBuilder(target, head.model),
        baseConfigFiles:
          repositoryPath === null ? this.parts.createConfigBuilder(target, base.model) : null,
        checkCommands: this.parts.resolveCheckCommands(target, head.model),
        checkEnvironment: lease.environment ?? undefined,
      };
      const { baselineCompileCheckService } = this.parts;
      const outcome: IBaselineCompileOutcome =
        repositoryPath === null
          ? await baselineCompileCheckService.checkDirectory(
              checkRequest,
              join(base.outputRoot, target),
              collector,
            )
          : await baselineCompileCheckService.check(
              {
                ...checkRequest,
                repositoryPath,
                releaseBranch: resolveReleaseBranch(head.targets, target, head.githubOrg),
              },
              collector,
            );
      return {
        target,
        baselineRevision: outcome.baselineRevision,
        checkedFiles: outcome.checkedFiles,
      };
    } finally {
      await lease.release();
    }
  }

  /**
   * Picks the SDK repository whose baseline one target is checked against.
   *
   * @returns the target's own repository under `sdkRepositoryByTarget`, else `sdkRepository`; `null`
   *   to check the base build's own tests.
   */
  private resolveSdkRepository(request: IDiffRequest, target: string): string | null {
    if (request.sdkRepositoryByTarget === undefined) {
      return request.sdkRepository;
    }
    return request.sdkRepositoryByTarget.get(target) ?? null;
  }
}

/**
 * Drops a change to what `diff` reports.
 *
 * @param change - the change.
 * @param verdict - the verdict its target's rules gave it.
 * @returns the kind, path, source path and verdict.
 */
function toDiffChange(change: ISurfaceChange, verdict: CompatibilityVerdict): IDiffChange {
  return { kind: change.kind, path: change.path, renamedFrom: change.renamedFrom, verdict };
}
