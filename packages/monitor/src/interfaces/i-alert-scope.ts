import type { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IMonitorCheckState } from './i-monitor-check-state.js';
import type { ICheckTransition } from './i-check-transition.js';
import type { IMonitorRunReport } from './i-monitor-run-report.js';
import type { IMonitorState } from './i-monitor-state.js';
import type { ISlackRunLinks } from './i-slack-run-links.js';

/**
 * What one channel is told about one run (F48, M17 design §5.4): the run, the changes of the checks routed to the
 * channel, and the links. `NotificationService` builds one per channel; the channel plans its messages from it.
 */
export interface IAlertScope {
  /** The run's report, redacted, with each check's `recovered` and `missedRuns` set. */
  report: IMonitorRunReport;
  /** What changed since the previous run, for the checks routed to the channel only. */
  transitions: readonly ICheckTransition[];
  /**
   * The state entries the previous run left, for deciding what is a change: a check with no entry, or none failing,
   * is failing for the first time when it fails now.
   */
  previousChecks: readonly IMonitorCheckState[];
  /** The checks routed to the channel, sorted by name. */
  checkNames: readonly string[];
  /** Each check's `notify`, parallel to `checkNames`. */
  notifyModes: readonly MonitorNotifyMode[];
  /** The state the previous run left, where a PagerDuty channel reads the incidents it holds open. */
  previous: IMonitorState;
  /** The run's links, runner and environment, and its redaction set. */
  links: ISlackRunLinks;
  /** The environment core passes in, where each `{{env.NAME}}` of the channel resolves. */
  environment: Readonly<Record<string, string>>;
}
