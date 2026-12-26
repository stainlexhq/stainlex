import { partlyHonouredKeys } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';

/**
 * Tells whether a finding only says that what a key writes is not finished (`partlyHonouredKeys`): the SDK is
 * written all the same, and conformance is what checks it (F31, M9 task 762).
 */
function isUnfinishedKey({ code, location }: IDiagnostic): boolean {
  return (
    code === 'Config/NotYetHonoured' && partlyHonouredKeys.includes(location.config?.keyPath ?? '')
  );
}

/**
 * Lists what stands against a conformance fixture's build.
 *
 * @param outcome - the build's outcome.
 * @returns its Error and Fatal diagnostics, in its order, without those of an unfinished key.
 */
export function listFixtureBuildErrors(outcome: IBuildOutcome): IDiagnostic[] {
  return outcome.diagnostics.filter(
    (diagnostic) =>
      (diagnostic.severity === DiagnosticSeverity.error ||
        diagnostic.severity === DiagnosticSeverity.fatal) &&
      !isUnfinishedKey(diagnostic),
  );
}

/**
 * Tells whether a conformance fixture's build failed: a build whose only errors are those of an unfinished key did
 * not.
 *
 * @param outcome - the build's outcome.
 * @returns whether the fixture has no SDK to run.
 */
export function isFixtureBuildFailing(outcome: IBuildOutcome): boolean {
  const isOnlyUnfinished =
    outcome.error === null &&
    outcome.failedTargets.length === 0 &&
    listFixtureBuildErrors(outcome).length === 0 &&
    outcome.diagnostics.some(isUnfinishedKey);
  return outcome.isFailing && !isOnlyUnfinished;
}
