import { type IBuildOutcome, type IWrittenTarget, ShapeMemberKind } from '@stainlex/core';

import { formatCount } from './format-count.function.js';

/**
 * The `pretty` lines that follow a finished run's diagnostics: one per target written, one per
 * target written whose check failed after that, one per target not written, one per written target `build --skip-unsupported` left members out of, then
 * the summary.
 *
 * @remarks
 * Kept out of `DiagnosticsReporterService`, which is at the file-length cap; that reporter still
 * writes these lines.
 *
 * @param outcome - the run's targets, the members left out and its diagnostics.
 * @returns the lines, in print order.
 */
export function renderBuildOutcomeLines(outcome: IBuildOutcome): string[] {
  const result = outcome.isFailing ? 'failed' : 'succeeded';
  const writtenFailedTargets = outcome.writtenFailedTargets ?? [];
  const unwrittenTargets = outcome.failedTargets.filter((failedTarget) =>
    writtenFailedTargets.every(({ target }) => target !== failedTarget),
  );
  return [
    ...outcome.writtenTargets.map((writtenTarget) => renderWrittenTarget(writtenTarget)),
    ...writtenFailedTargets.map(
      ({ target, outputPath, fileCount }) =>
        `Wrote ${target} to ${outputPath} (${fileCount} files); its check failed.`,
    ),
    ...unwrittenTargets.map(
      (target) =>
        `Did not write ${target}: it has a shape it cannot write yet (Unsupported/NotYetWritten) or a failed lint or test step, so its output path is unchanged.`,
    ),
    ...renderSkippedSummaries(outcome),
    `${outcome.diagnostics.length} diagnostic(s); the run ${result}.`,
  ];
}

/**
 * One written target. Only a target whose lint and test steps passed is written; a target whose
 * checks could not run says why (`not checked (uv was not found)`, H-17 (a)), and one whose writer
 * declares no check command says that none ran, never that they passed. Under `--skip-tests` only lint passed. A target with
 * a check of its own, such as the docs site, says what that looked at. A target committed under
 * `build --integrate` names the branch it was committed onto.
 *
 * @param writtenTarget - the target written.
 * @returns its line.
 */
function renderWrittenTarget(writtenTarget: IWrittenTarget): string {
  const { checkedSummary, uncheckedReason } = writtenTarget;
  let checks = 'no lint or test command was run for this target';
  if (uncheckedReason !== null) {
    checks = `not checked (${uncheckedReason})`;
  } else if (checkedSummary !== undefined) {
    checks = checkedSummary;
  } else if (writtenTarget.hasCheckCommands) {
    checks = renderPassedSteps(writtenTarget);
  }
  if (writtenTarget.committedBranch !== undefined) {
    return `Committed ${writtenTarget.target} to the '${writtenTarget.committedBranch}' branch of ${writtenTarget.outputPath} (${writtenTarget.fileCount} files; nothing is committed when it already matches the branch tip); the working tree is untouched; ${checks}.`;
  }
  return `Wrote ${writtenTarget.target} to ${writtenTarget.outputPath} (${writtenTarget.fileCount} files); ${checks}.`;
}

/**
 * Says which steps of a checked target passed. When the check of the package beside the SDK, such as the MCP server, did
 * not pass, the line says so and claims the steps for the SDK alone (R93).
 *
 * @param writtenTarget - the target, whose check commands ran.
 * @returns the text, without a full stop.
 */
function renderPassedSteps({ areTestsSkipped, packageCheckNote }: IWrittenTarget): string {
  if (packageCheckNote === undefined) {
    return areTestsSkipped === true ? 'lint passed, tests not run' : 'lint and tests passed';
  }
  return areTestsSkipped === true
    ? `the SDK passed its lint, its tests were not run, and ${packageCheckNote}`
    : `the SDK passed its lint and its tests, but ${packageCheckNote}`;
}

/**
 * One line per written target `build --skip-unsupported` left members out of (design v1 §4.4,
 * task 1313): "python: written without 6 methods (see the Warnings).", naming the models too when
 * any was left out.
 *
 * @param outcome - the run's written targets and the members left out.
 * @returns the lines; none for a target nothing was left out of.
 */
function renderSkippedSummaries(outcome: IBuildOutcome): string[] {
  const skippedMembers = outcome.skippedMembers ?? [];
  return outcome.writtenTargets.flatMap(({ target }) => {
    const counts = [ShapeMemberKind.method, ShapeMemberKind.model]
      .map((kind) => ({
        kind,
        count: skippedMembers.filter((member) => member.target === target && member.kind === kind)
          .length,
      }))
      .filter(({ count }) => count > 0)
      .map(({ kind, count }) => formatCount(count, kind));
    return counts.length === 0
      ? []
      : [`${target}: written without ${counts.join(' and ')} (see the Warnings).`];
  });
}
