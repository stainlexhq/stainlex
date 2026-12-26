import type { IPreparedOutput } from '@stainlex/writer-kit';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';

/**
 * Describes a target whose files were committed.
 *
 * @param request - what was checked: the target, its output path, its SDK model and whether `--skip-tests` was on.
 * @param prepared - its committed output.
 * @param checkResult - how its checks ended; `failed` only for a target with owned paths.
 * @returns the written target.
 */
export function toWrittenTarget(
  { selectedTarget, model, isTestStepSkipped }: ITargetCheckRequest,
  prepared: IPreparedOutput,
  checkResult: ITargetCheckResult,
): IWrittenTarget {
  const { writer, outputPath } = selectedTarget;
  const hasCommands = writer.resolveCheckCommands(model).length > 0;
  return {
    target: writer.target,
    outputPath,
    fileCount: prepared.files.length,
    hasCheckCommands:
      (hasCommands || writer.projectCheck !== undefined) &&
      checkResult.outcome === TargetCheckOutcome.passed,
    uncheckedReason: checkResult.uncheckedReason,
    ...(isTestStepSkipped && hasCommands && checkResult.outcome === TargetCheckOutcome.passed
      ? { areTestsSkipped: true }
      : {}),
    ...(checkResult.checkedSummary === undefined
      ? {}
      : { checkedSummary: checkResult.checkedSummary }),
    ...(checkResult.packageCheckNote === undefined
      ? {}
      : { packageCheckNote: checkResult.packageCheckNote }),
    ownedOutput:
      prepared.ownedPaths === null
        ? null
        : {
            ownedPaths: prepared.ownedPaths,
            scaffoldFiles: prepared.files.filter(({ scaffold }) => scaffold !== undefined),
          },
  };
}
