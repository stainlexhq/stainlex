import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import type { ICheckEnvironmentRequest } from '../interfaces/i-check-environment-request.js';

/**
 * Raises the Warning of a target written but not checked, unless the request silences it (a caller
 * that reports the lease's `uncheckedReason` itself, as `diff --breaking` does).
 *
 * @param request - the target whose environment could not be had.
 * @param reason - why, for the message.
 * @param collector - receives the Warning.
 * @param code - the diagnostic code of the failure.
 */
export function warnTargetNotChecked(
  request: ICheckEnvironmentRequest,
  reason: string,
  collector: DiagnosticCollector,
  code: string,
): void {
  if (request.isWarningSilenced === true) {
    return;
  }
  collector.add({
    code,
    severity: DiagnosticSeverity.warning,
    message: `The ${request.writer.target} SDK was written but not checked: ${reason}`,
    location: { spec: null, config: null, surface: null },
    target: request.writer.target,
    fix: null,
  });
}
