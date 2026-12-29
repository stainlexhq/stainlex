import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';

/**
 * Says in one line why a step failed, for the run history (F48 M17, appendix §A.3).
 *
 * @param step - a failed step, already redacted.
 * @returns the step's failure, else its first failed assertion; never its response excerpt.
 */
export function describeStepFailure(step: IMonitorStepResult): string {
  if (step.failure !== null) {
    return `${step.failure.kind}: ${step.failure.reason}`;
  }
  const assertion = step.assertions.find(
    (candidate) => candidate.status === MonitorStepStatus.failed,
  );
  if (assertion === undefined) {
    return 'the step failed';
  }
  if (assertion.description === matchesSchemaDescription) {
    return `${assertion.description}: ${assertion.actual}`;
  }
  return `${assertion.description}: expected ${assertion.expected}, got ${assertion.actual}`;
}
