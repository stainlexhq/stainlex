import type { ICheckRule } from './i-check-rule.js';
import type { ICheckVerdict } from './i-check-verdict.js';
import type { ISignal } from './i-signal.js';

/** What a component's next state follows from (F50, appendix 2 §I). */
export interface ISignalSource {
  /** Its state a minute ago; `unknown` before its first. */
  previous: ISignal;
  /** What each of its checks says. */
  verdicts: readonly ICheckVerdict[];
  /** Whether a draft or an incident of the signal is open, or its failure was waved away and is not over yet. */
  isIncidentOpen: boolean;
  /** The time, and the component's waiting times. */
  rule: ICheckRule;
}
