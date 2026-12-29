import type { ICheckRule } from './i-check-rule.js';
import type { ISignal } from './i-signal.js';

/** A component that checks watch, with what is known of its signal (F50, appendix §A). */
export interface ISignalRow
  extends Omit<ICheckRule, 'nowMs'>, Pick<ISignal, 'failingSince' | 'passingSince'> {
  /** The component. */
  componentId: string;
  /** Its state a minute ago; `null` before its first. */
  state: ISignal['state'] | null;
  /** Whether a draft or an incident of the signal is open. */
  isIncidentOpen: 0 | 1;
}
