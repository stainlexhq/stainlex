import type { ExplainSubjectKind } from '../enums/explain-subject-kind.enum.js';
import type { IConfigKeyExplanation } from './i-config-key-explanation.js';
import type { IDiagnosticExplanation } from './i-diagnostic-explanation.js';

/**
 * What `stainlex explain <subject> --format json` prints (M11 design v2 §5.2).
 *
 * @remarks
 * A document of its own. Keys are written in this order. Its schema is `explainResultSchema`, one of the documents
 * `stainlex schema --result` accepts.
 */
export interface IExplainJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The subject, as asked. */
  subject: string;
  /** Whether the subject is a diagnostic code or a config key. */
  kind: ExplainSubjectKind;
  /** The diagnostic code's explanation, or `null` for a config key. */
  diagnostic: IDiagnosticExplanation | null;
  /** The config key's explanation, or `null` for a diagnostic code. */
  configKey: IConfigKeyExplanation | null;
}
