import type { ITargetSkipOutcome } from '../interfaces/i-target-skip-outcome.js';
import type { IUnwritableShapeReport } from '../interfaces/i-unwritable-shape-report.js';

/**
 * Files one target in the report of a build's inspection: blocked when it was refused before or by its
 * inspection, else with the model it writes and the members left out of it.
 *
 * @param report - the report so far; extended in place.
 * @param target - the target.
 * @param outcome - its last inspection, or `null` when its writer refused the config or a target it is
 *   built on is blocked.
 */
export function addToShapeReport(
  report: IUnwritableShapeReport,
  target: string,
  outcome: ITargetSkipOutcome | null,
): void {
  if (outcome === null || outcome.inspection.shapes.length > 0) {
    report.blockedTargets.push(target);
    return;
  }
  report.targetModels.push({ target, model: outcome.writtenModel });
  report.skippedMembers.push(...outcome.skippedMembers);
}
