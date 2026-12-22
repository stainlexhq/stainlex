import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IDeliveryResult } from './i-delivery-result.js';
import type { IMonitorCheckResult } from './i-monitor-check-result.js';
import type { IMonitorNotificationResult } from './i-monitor-notification-result.js';

/**
 * What `RunReportService.buildReport` turns into a run report (F48, appendix C.2).
 */
export interface IRunReportInput {
  /** The run's id; unset for a report that carries none. */
  runId?: string;
  /** The run's location; unset for a report that carries none. */
  location?: string;
  /** The run's label. */
  label: string;
  /** When the run started, from `IClock`. */
  startedAt: Date;
  /** When the run finished, from `IClock`. */
  finishedAt: Date;
  /** One result per check, in any order. */
  results: readonly IMonitorCheckResult[];
  /** One result per Slack route. */
  notifications: readonly IMonitorNotificationResult[];
  /** One result per channel message; unset before the run's alerts are delivered. */
  deliveries?: readonly IDeliveryResult[];
  /** Every diagnostic the run raised. */
  diagnostics: readonly IDiagnostic[];
}
