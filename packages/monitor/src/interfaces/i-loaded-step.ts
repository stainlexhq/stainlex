import type { ILoadedStepGuard } from './i-loaded-step-guard.js';
import type { IMonitorStepConfig } from './i-monitor-step-config.js';

/** One step of a loaded check, with what the loader works out for it (appendix 2 §J.1). */
export interface ILoadedStep {
  /** The step as written (appendix A.2). */
  config: IMonitorStepConfig;
  /** 1-based position among the check's steps; the step number in reports. */
  index: number;
  /** The step's name, else `METHOD` and the path template (or URL) of a request, else the `call` name. */
  label: string;
  /** The step's `timeoutMs`, else the check's, else 30000. */
  timeoutMs: number;
  /**
   * On the last step a `use` expanded to: the `variables` of that `use` step (and of each `use` around it, innermost
   * first), set once this step has passed.
   */
  useVariables?: ReadonlyArray<Readonly<Record<string, string>>>;
  /**
   * On a step inside a condition block that ends a `use` written inside that block: how many of `useVariables`, from
   * the first, belong to uses inside the block. When the block did not hold, those uses never ran, so only the
   * entries after them are set (M17).
   */
  useVariablesInBlock?: number;
  /** On a step inside a condition block: the block's step and its `if`; the step is skipped when it did not hold. */
  guard?: ILoadedStepGuard;
}
