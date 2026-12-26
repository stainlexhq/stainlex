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
 * @param checkResult - how its checks ended; `failed` only for a target with owned paths.
 * @param isTestStepSkipped - `--skip-tests`.
 * @returns the written target.
 */
export function toWrittenTarget(
  { writer, outputPath }: ISelectedTarget,
  prepared: IPreparedOutput,
  checkResult: ITargetCheckResult,
  isTestStepSkipped: boolean,
): IWrittenTarget {
  return {
    target: writer.target,
    outputPath,
    fileCount: prepared.files.length,
    hasCheckCommands:
      (writer.checkCommands.length > 0 || writer.projectCheck !== undefined) &&
      checkResult.outcome === TargetCheckOutcome.passed,
    uncheckedReason: checkResult.uncheckedReason,
    ...(isTestStepSkipped &&
    writer.checkCommands.length > 0 &&
    checkResult.outcome === TargetCheckOutcome.passed
      ? { areTestsSkipped: true }
      : {}),
    ...(checkResult.checkedSummary === undefined
      ? {}
      : { checkedSummary: checkResult.checkedSummary }),
    ownedOutput:
      prepared.ownedPaths === null
        ? null
        : {
            ownedPaths: prepared.ownedPaths,
            scaffoldFiles: prepared.files.filter(({ scaffold }) => scaffold !== undefined),
          },
  };
}
