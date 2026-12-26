import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/** Why a release of the Go SDK did not raise its CLI, as `Release/CliNotBumped` says it (F38, M10 task 833). */
export interface ICliBumpFinding {
  /** How bad it is: an Error when something is to be fixed, else a Warning or a Note. */
  readonly severity: DiagnosticSeverity;
  /** The end of a sentence on the CLI, without a full stop. */
  readonly reason: string;
  /** What to do. */
  readonly fix: string;
}
