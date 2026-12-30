import type { ICheckRule } from './i-check-rule.js';
import type { ISignal } from './i-signal.js';

/** A component that checks watch, with what is known of its signal (F50, appendix §A). */
export interface ISignalRow
  extends Omit<ICheckRule, 'nowMs'>, Pick<ISignal, 'failingSince' | 'passingSince'> {
  /** The component. */
  componentId: string;
  /** Its state a minute ago; `null` before its first. */
  state: ISignal['state'] | null;
  /** Whether a person waved its failure away. */
  isDismissed: 0 | 1;
  /** Whether a draft or an incident of the signal is open, or its failure was waved away and is not over yet. */
  isIncidentOpen: 0 | 1;
}
