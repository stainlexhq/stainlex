import type { DiagnosticSeverity } from '@stainlex/writer-kit';

/** The diagnostic one kind of CLI shape is raised as. */
export interface ICliShapeDiagnostic {
  /** The catalogued code. */
  code: string;
  /** Its severity. An Error stops the target; the others do not. */
  severity: DiagnosticSeverity;
}
