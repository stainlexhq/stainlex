import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * Raises the `Build/TestsSkipped` Note for a target whose output is committed.
 *
 * @remarks
 * Raised only after the commit, so a target that fails to commit leaves no Note: F04 and F42
 * promise one per target built.
 *
 * @param target - the target built without running its tests.
 * @param collector - receives the Note.
 */
export function raiseTestsSkippedNote(target: string, collector: DiagnosticCollector): void {
  collector.add({
    code: 'Build/TestsSkipped',
    severity: DiagnosticSeverity.note,
    message: `The SDK's tests were not run for the ${target} target because of --skip-tests.`,
    location: { spec: null, config: null, surface: null },
    target,
    fix: null,
  });
}
