import type { IMonitorConditionConfig } from './i-monitor-condition-config.js';

/** The condition an inner step of a condition block runs under (F48, M17 appendix §A.5). */
export interface ILoadedStepGuard {
  /** The 1-based index of the block's own step, whose result holds the condition's outcome. */
  blockIndex: number;
  /** The block's `if`. */
  condition: IMonitorConditionConfig;
}
