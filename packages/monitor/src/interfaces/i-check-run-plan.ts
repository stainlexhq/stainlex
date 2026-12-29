import type { ICheckRunContext } from './i-check-run-context.js';
import type { ILoadedCheck } from './i-loaded-check.js';

/**
 * What one run executes and in what order (F50, appendix 2 §G).
 */
export interface ICheckRunPlan {
  /** Each check with its context, in the order the results are given in. */
  contexts: ReadonlyMap<ILoadedCheck, ICheckRunContext>;
  /** The same checks in the order they are started in. */
  startOrder: readonly ILoadedCheck[];
  /** The most checks at once, a whole number from 1. */
  concurrency: number;
}
