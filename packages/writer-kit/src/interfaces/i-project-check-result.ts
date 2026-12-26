import type { IDiagnostic } from '@stainlex/diagnostics';

/** What a project check found, before core adds the target and the location (M20 task 1553). */
export type IProjectCheckFinding = Pick<
  IDiagnostic,
  'code' | 'severity' | 'message' | 'fix' | 'detail'
>;

/** How a target's own project check ended (M20 task 1553). */
export interface IProjectCheckResult {
  /** What to report. An Error in it means the check failed. */
  readonly findings: readonly IProjectCheckFinding[];
  /** Why the project was not checked, such as `Bun is not supported`; `null` when it was. */
  readonly uncheckedReason: string | null;
  /**
   * What was looked at, such as `the site was built and checked`: the end of the target's line in the build summary.
   * Absent when the check stopped early or did not run.
   */
  readonly checkedSummary?: string;
}
