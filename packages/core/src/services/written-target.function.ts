import type { ISdkModel } from '@stainlex/sdk-model';
import type { IPreparedOutput } from '@stainlex/writer-kit';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ISelectedTarget } from '../interfaces/i-selected-target.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';

/**
 * Describes a target whose files were committed.
 *
 * @param selectedTarget - the target and its output path.
 * @param model - the SDK model it was written from.
 * @param prepared - its committed output.
 * @param checkResult - how its checks ended; `failed` only for a target with owned paths.
 * @returns the written target.
 */
export function toWrittenTarget(
  { writer, outputPath }: ISelectedTarget,
  model: ISdkModel,
  prepared: IPreparedOutput,
  checkResult: ITargetCheckResult,
): IWrittenTarget {
  return {
    target: writer.target,
    outputPath,
    fileCount: prepared.files.length,
    hasCheckCommands:
      (writer.resolveCheckCommands(model).length > 0 || writer.projectCheck !== undefined) &&
      checkResult.outcome === TargetCheckOutcome.passed,
    uncheckedReason: checkResult.uncheckedReason,
    ownedOutput:
      prepared.ownedPaths === null
        ? null
        : {
            ownedPaths: prepared.ownedPaths,
            scaffoldFiles: prepared.files.filter(({ scaffold }) => scaffold !== undefined),
          },
  };
}
