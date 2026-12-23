import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * A finding about one spec schema, before it is located: what `SchemaDiagnosticService` turns into a
 * diagnostic.
 */
export interface ISchemaFinding {
  /** A catalogued code, for example `Schema/EnumHasOneMember`. */
  code: string;
  /** One of the code's allowed severities. */
  severity: DiagnosticSeverity;
  /** What is wrong, in a sentence. */
  message: string;
  /** The JSON pointer of the schema the finding is about. */
  jsonPointer: string;
  /** How to fix it, or `null` when there is nothing useful to say. */
  fix: string | null;
  /**
   * Maintainer text, the owner and phase behind the finding, which goes in the diagnostic's
   * `detail`, never its message (design v1 §5.3, task 1312); absent for none.
   */
  detail?: string;
}
