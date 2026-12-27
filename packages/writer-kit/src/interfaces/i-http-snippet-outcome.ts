import type { ITargetWarning } from './i-target-warning.js';

/** A method's curl or PowerShell snippet, or why it is left out (F36, task 716, R-N). */
export interface IHttpSnippetOutcome {
  /** The snippet, LF line ends, no trailing LF; `null` when it is left out. */
  snippet: string | null;
  /** Why the snippet is left out, each with its `cause`; none for a snippet, or for a `document: false` method. */
  warnings: readonly ITargetWarning[];
}
