import type { DomainException } from '@stainlex/diagnostics';
import type { IMigrationReport } from '@stainlex/migrate';

/**
 * What `stainlex migrate` found (F46).
 */
export interface IMigrateOutcome {
  /** The report, always built; its `inputs` and `editions` are `null` when the run stopped before it knew them. */
  report: IMigrationReport;
  /** The report as Markdown, for people. */
  markdown: string;
  /** Whether the run failed: an unsuppressed Error or Fatal, or no config or spec could be read. */
  isFailing: boolean;
  /**
   * The deliberate failure that stopped the report after `--write` changed files (such as a spec
   * that is not there), or `null`; the report still carries the undo.
   */
  error: DomainException | null;
}
