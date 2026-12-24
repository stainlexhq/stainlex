import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ILoadedStep } from '../interfaces/i-loaded-step.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IStepExecution } from '../interfaces/i-step-execution.js';

/** The reason a step that starts after the check's limit fails with. */
const checkTimeoutReason = 'the check reached its 10-minute limit';

/**
 * A step result with no evidence: one never run, or skipped with its check (F48, appendix C.2).
 *
 * @param step - the loaded step.
 * @param status - how it ended.
 * @returns the result, with no request, response, assertion, extraction or script.
 */
export function toStepResult(step: ILoadedStep, status: MonitorStepStatus): IMonitorStepResult {
  return {
    index: step.index,
    label: step.label,
    status,
    failure: null,
    request: null,
    response: null,
    assertions: [],
    extracted: [],
    logLines: [],
    scriptsRun: 0,
    scriptsPassed: 0,
  };
}

/**
 * A step of a condition block that did not hold, or an importer marker: `skipped`, never sent (M17 design 2 §8.3,
 * §8.6).
 *
 * @param step - the loaded step.
 * @param isUnconverted - `true` for a marker skipped for being one, which its result then says, so it is never read
 *   as skipped by a block before it.
 * @returns the execution: no extraction, diagnostic or exchange.
 */
export function toSkippedExecution(step: ILoadedStep, isUnconverted: boolean): IStepExecution {
  const result = toStepResult(step, MonitorStepStatus.skipped);
  return {
    result: isUnconverted ? { ...result, isUnconverted } : result,
    extracted: {},
    diagnostics: [],
    exchange: null,
  };
}

/**
 * A step the check's 10-minute deadline ended.
 *
 * @param step - the loaded step.
 * @returns the execution, failed as `checkTimeout`.
 */
export function toCheckTimeoutExecution(step: ILoadedStep): IStepExecution {
  return {
    result: {
      ...toStepResult(step, MonitorStepStatus.failed),
      failure: { kind: MonitorFailureKind.checkTimeout, reason: checkTimeoutReason },
    },
    extracted: {},
    diagnostics: [],
    exchange: null,
  };
}
