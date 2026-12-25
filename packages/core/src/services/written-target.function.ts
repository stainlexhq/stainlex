import type { IPreparedOutput } from '@stainlex/writer-kit';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';

/**
 * Describes a target whose files were committed.
 *
 * @param selectedTarget - the target and its output path.
 * @param prepared - its committed output.
 * @param checkResult - how its checks ended; not `failed`.
 * @returns the written target, naming every scaffold file its writer produces, written or kept.
 */
export function toWrittenTarget(
  { writer, outputPath }: ISelectedTarget,
  prepared: IPreparedOutput,
  checkResult: ITargetCheckResult,
): IWrittenTarget {
  const writtenScaffoldPaths = prepared.files
    .filter(({ scaffold }) => scaffold !== undefined)
    .map(({ path }) => path);
  return {
    target: writer.target,
    outputPath,
    fileCount: prepared.files.length,
    hasCheckCommands:
      writer.checkCommands.length > 0 && checkResult.outcome === TargetCheckOutcome.passed,
    uncheckedReason: checkResult.uncheckedReason,
    scaffoldPaths: [...writtenScaffoldPaths, ...prepared.keptScaffoldPaths].sort(),
  };
}
