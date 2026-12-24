import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/** One finding about a config key, before it is located and raised (F13's scheme checks). */
export interface IConfigFinding {
  /** A catalogued code, for example `Pagination/DuplicatePurpose`. */
  code: string;
  /** One of the code's allowed severities. */
  severity: DiagnosticSeverity;
  /** What is wrong, in a sentence. */
  message: string;
  /** The tokens of the config key it is about, for example `['pagination', '[0]', 'name']`. */
  keyTokens: readonly string[];
  /** How to fix it, or `null` when there is nothing useful to say. */
  fix: string | null;
  /**
   * Maintainer text, the owner and phase behind the finding, which goes in the diagnostic's
   * `detail`, never its message (design v1 §5.3, task 1312); absent for none.
   */
  detail?: string;
}
