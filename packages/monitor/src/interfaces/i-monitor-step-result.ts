import type { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IConditionEvidence } from './i-condition-evidence.js';
import type { IMonitorAssertionResult } from './i-monitor-assertion-result.js';
import type { IMonitorRequestSummary } from './i-monitor-request-summary.js';
import type { IMonitorResponseSummary } from './i-monitor-response-summary.js';
import type { IMonitorStepFailure } from './i-monitor-step-failure.js';

/**
 * How one step of a check's last attempt ended (F48, appendix C.2).
 */
export interface IMonitorStepResult {
  /** The step's 1-based position in the check file. */
  index: number;
  /** The step's label: its `name`, else `<METHOD> <path template>`, else the `call` name (appendix B.2). */
  label: string;
  /** How it ended. */
  status: MonitorStepStatus;
  /** Why it failed before or instead of its assertions; `null` when it did not. */
  failure: IMonitorStepFailure | null;
  /** The request it sent, redacted; `null` for a pause or a step that never sent one. */
  request: IMonitorRequestSummary | null;
  /** The response it received; `null` when none arrived. */
  response: IMonitorResponseSummary | null;
  /** One result per assertion, in the order written. */
  assertions: IMonitorAssertionResult[];
  /** The names of the variables the step extracted; never their values. */
  extracted: string[];
  /** What the step's before and after scripts logged, in order, redacted; empty when it has no script (task 959). */
  logLines: string[];
  /** How many of the step's before and after scripts ran; `0` when it has none (task 959). */
  scriptsRun: number;
  /**
   * How many of the scripts that ran passed: ended without a script failure and with no failed assertion; `0` when
   * the step has none (task 959).
   */
  scriptsPassed: number;
  /**
   * On a condition block's own step only (M17 appendix §A.5): how its `if` was decided; `null` when a template in it
   * had no value. Absent on every other step.
   */
  condition?: IConditionEvidence | null;
  /**
   * On an importer marker the run skipped because it is one (M17 design 2 §8.6): `true`. Absent on every other step,
   * a marker inside a condition block that did not hold included, since that block skipped it.
   */
  isUnconverted?: boolean;
}
