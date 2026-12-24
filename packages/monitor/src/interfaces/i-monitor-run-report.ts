import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IDeliveryResult } from './i-delivery-result.js';
import type { IHeartbeatResult } from './i-heartbeat-result.js';
import type { IMonitorCheckResult } from './i-monitor-check-result.js';
import type { IMonitorNotificationResult } from './i-monitor-notification-result.js';

/**
 * One `monitor run`, as `--format json` prints it and `monitor explain` reads it (F48, appendix C.2).
 *
 * @remarks
 * Keys in this order; `checks` by name. Every string is redacted before it enters the report.
 * `monitorRunReportSchema` is its JSON Schema (`monitor schema --report`).
 */
export interface IMonitorRunReport {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /** The run's sortable id (`createRunId`); absent from a report written before M17. */
  runId?: string;
  /** Where the run ran: `--location`, else `default` (design 2 §7.3); absent from a report written before M17. */
  location?: string;
  /** The run's label: `--label`, else the default the runner chooses (design §6). */
  label: string;
  /** When the run started, ISO 8601 UTC from `IClock`. */
  startedAt: string;
  /** When the run finished, ISO 8601 UTC from `IClock`. */
  finishedAt: string;
  /**
   * Whether the run fails: a check failed, a message on any channel was not delivered, or a `Monitor/*` Error was
   * raised.
   */
  isFailing: boolean;
  /** One result per selected check, sorted by name. */
  checks: IMonitorCheckResult[];
  /** One result per Slack route of the run. */
  notifications: IMonitorNotificationResult[];
  /**
   * One result per channel message (M17 appendix §A.2, G-24); its Slack entries are `notifications` again. Absent
   * from a report written before M17 or by a run interrupted before its alerts.
   */
  deliveries?: IDeliveryResult[];
  /** Every `Monitor/*` diagnostic the run raised; a failed check is a result, never a diagnostic. */
  diagnostics: IDiagnostic[];
  /**
   * The run's heartbeat outcome (M17 design 2 §6.3), set after the state, history and report writes, so the history
   * record and the HTML report do not carry it; unset when `config.yml` sets no heartbeat.
   */
  heartbeat?: IHeartbeatResult | null;
}
