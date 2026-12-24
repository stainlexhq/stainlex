import type { IPythonArgument } from './i-python-argument.js';

/**
 * One keyword-only argument of a resource method that the method sends as a header, not in its
 * query or body (M5a task 478, M18 task 1432): always optional, merged into `extra_headers` before
 * the call.
 */
export interface IPythonHeaderArgument extends IPythonArgument {
  /** The header the value is sent as, exactly as the spec names it, such as `anthropic-beta`. */
  wireName: string;
  /** Whether it is a list whose items are joined with commas (A's `betas`), else a plain string. */
  isList: boolean;
}
