import type { ITargetWarning } from './i-target-warning.js';

/** A method's curl snippet, or why it is left out (F36, task 716). */
export interface ICurlSnippetOutcome {
  /** The snippet, LF line ends, no trailing LF; `null` when it is left out. */
  snippet: string | null;
  /** Why the snippet is left out when a finding says so: a credential variable that is not a shell name. */
  warnings: readonly ITargetWarning[];
}
