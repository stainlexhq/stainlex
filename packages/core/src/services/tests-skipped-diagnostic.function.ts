import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

/**
 * Describes a target whose tests `--skip-tests` left out as one `Build/TestsSkipped` Note, so a build
 * without them never passes for one with them.
 *
 * @param target - the target.
 * @returns the finding.
 */
export const toTestsSkippedDiagnostic = (target: string): IDiagnostic => ({
  code: 'Build/TestsSkipped',
  severity: DiagnosticSeverity.note,
  message: `The SDK's tests were not run for the ${target} target because of --skip-tests.`,
  location: { spec: null, config: null, surface: null },
  target,
  fix: null,
});
