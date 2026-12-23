import { isDeepStrictEqual } from 'node:util';

import type { IKeyPositionIndex, ITransformConfig } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  type IConfigLocation,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import { transformCommandArguments } from '../constants/transform-command-arguments.constant.js';
import { TransformCommand } from '../enums/transform-command.enum.js';
import { TransformFailureKind } from '../enums/transform-failure-kind.enum.js';
import { TransformFailedException } from '../exceptions/transform-failed.exception.js';
import type { IBundledSpec } from '../interfaces/i-bundled-spec.js';
import type { ITransformContext } from '../interfaces/i-transform-context.js';
import type { ITransformOutcome } from '../interfaces/i-transform-outcome.js';
import type { ITransformRun } from '../interfaces/i-transform-run.js';
import type { ITransformedSpec } from '../interfaces/i-transformed-spec.js';
import type { TransformCommandService } from './transform-command.service.js';

/** Where the transform entries live in the config. */
const transformsKeyPath = 'openapi.transforms';
/** Their deprecated spelling, which validation copies under `transforms` when that is unset. */
const deprecatedTransformsKeyPath = 'openapi.transformations';

/**
 * Applies `openapi.transforms` to the bundled spec, entry by entry, before it is validated (F5).
 *
 * @remarks
 * - Entries run in declared order, each on the previous one's result.
 * - An entry that cannot apply is `Transform/Failed` and stops the stage: the later stages see
 *   the document as it stood before that entry, and the later entries never run.
 * - An entry that leaves the document deep-equal is `Transform/Useless`, so a transform made
 *   redundant by an upstream fix is found.
 * - An entry without `command` is `Transform/MissingCommand` and is skipped. It suggests a
 *   command only when exactly one command's arguments fit the entry's.
 * - A command outside the six Stainless documents is `Config/NotYetHonoured` and is skipped (ruling
 *   S1): it would change the output, and no Stainless source says how.
 */
export class SpecTransformService {
  /**
   * @param transformCommandService - runs each entry's command.
   */
  constructor(private readonly transformCommandService: TransformCommandService) {}

  /**
   * Applies every transform.
   *
   * @param spec - the bundled spec, as the combiner left it.
   * @param context - the transforms and the config positions that locate them.
   * @param collector - receives every finding.
   * @returns the spec after the last entry that applied, with the origins kept in step and every
   *   written node naming its entry. With no transforms, the spec unchanged.
   */
  apply(
    spec: IBundledSpec,
    context: ITransformContext,
    collector: DiagnosticCollector,
  ): ITransformedSpec {
    const run: ITransformRun = {
      listKeyPath: this.resolveListKeyPath(context.configPositions),
      configPositions: context.configPositions,
      collector,
    };
    let outcome: ITransformOutcome = { data: spec.data, origins: spec.origins, configOrigins: [] };
    for (const [index, entry] of context.transforms.entries()) {
      const next = this.applyEntry(entry, index, outcome, run);
      if (next === null) {
        break;
      }
      outcome = next;
    }
    return { ...spec, ...outcome };
  }

  /**
   * Applies one entry.
   *
   * @returns the outcome after it, which is the one before it when the entry is skipped or
   *   useless, or `null` when it failed and the stage stops.
   */
  private applyEntry(
    entry: ITransformConfig,
    index: number,
    outcome: ITransformOutcome,
    run: ITransformRun,
  ): ITransformOutcome | null {
    const keyPath = `${run.listKeyPath}[${String(index)}]`;
    const command = Object.values(TransformCommand).find((known) => known === entry.command);
    if (command === undefined) {
      this.reportNotRunnable(entry, keyPath, run);
      return outcome;
    }
    try {
      const next = this.transformCommandService.run(
        command,
        entry.args ?? {},
        outcome,
        this.locate(run.configPositions, keyPath),
      );
      if (!isDeepStrictEqual(next.data, outcome.data)) {
        return next;
      }
      this.report(run, keyPath, {
        code: 'Transform/Useless',
        severity: DiagnosticSeverity.note,
        message: `${this.describe(entry, keyPath)} leaves the spec unchanged, so it can be removed.`,
        fix: null,
      });
      return outcome;
    } catch (error) {
      if (!(error instanceof TransformFailedException)) {
        throw error;
      }
      this.reportFailed(entry, keyPath, error, run);
      return null;
    }
  }

  /** Reports an entry with no command, or with one stainlex does not run. */
  private reportNotRunnable(entry: ITransformConfig, keyPath: string, run: ITransformRun): void {
    if (entry.command === undefined) {
      const [suggestion, ...others] = this.listFittingCommands(entry);
      this.report(run, keyPath, {
        code: 'Transform/MissingCommand',
        severity: DiagnosticSeverity.error,
        message: `${this.describe(entry, keyPath)} has no command, so it is skipped.`,
        fix:
          suggestion === undefined || others.length > 0
            ? null
            : `Add command: ${suggestion}, the one command its args fit.`,
      });
      return;
    }
    this.report(run, `${keyPath}.command`, {
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message: `${keyPath}.command ${entry.command} is not honoured yet: no Stainless source documents what it does, so the entry is skipped and the output would not match Stainless.`,
      fix: null,
      detail: 'Owner: F5, phase 1.',
    });
  }

  private reportFailed(
    entry: ITransformConfig,
    keyPath: string,
    failure: TransformFailedException,
    run: ITransformRun,
  ): void {
    this.report(run, keyPath, {
      code: 'Transform/Failed',
      severity: DiagnosticSeverity.error,
      message: `${this.describe(entry, keyPath)} failed (${failure.kind}): ${failure.detail}. The later transforms do not run.`,
      fix:
        failure.kind === TransformFailureKind.propertyExists
          ? 'Use command: merge to overwrite the existing properties, or remove the transform if the spec already has them.'
          : null,
    });
  }

  /** Lists the commands whose arguments fit the entry's: all required, nothing unread. */
  private listFittingCommands(entry: ITransformConfig): TransformCommand[] {
    const argNames = Object.keys(entry.args ?? {});
    return Object.values(TransformCommand).filter((command) => {
      const { required, optional } = transformCommandArguments[command];
      return (
        required.every((name) => argNames.includes(name)) &&
        argNames.every((name) => required.includes(name) || optional.includes(name))
      );
    });
  }

  private report(
    run: ITransformRun,
    keyPath: string,
    finding: Pick<IDiagnostic, 'code' | 'severity' | 'message' | 'fix' | 'detail'>,
  ): void {
    run.collector.add({
      ...finding,
      location: { spec: null, config: this.locate(run.configPositions, keyPath), surface: null },
      target: null,
    });
  }

  private describe(entry: ITransformConfig, keyPath: string): string {
    return entry.reason === undefined ? keyPath : `${keyPath} (${entry.reason})`;
  }

  private locate(positions: IKeyPositionIndex | null, keyPath: string): IConfigLocation | null {
    return positions?.positionOf(keyPath) ?? null;
  }

  /** The entries are located under the spelling the file uses; validation reads either. */
  private resolveListKeyPath(positions: IKeyPositionIndex | null): string {
    const isDeprecatedSpelling =
      positions !== null &&
      positions.positionOf(transformsKeyPath) === null &&
      positions.positionOf(deprecatedTransformsKeyPath) !== null;
    return isDeprecatedSpelling ? deprecatedTransformsKeyPath : transformsKeyPath;
  }
}
