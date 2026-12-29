import { runLeaseHeldCode } from '../constants/monitor-defaults.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRunOnceSummary } from '../interfaces/i-run-once-summary.js';

/**
 * Folds a run report into the totals a runner entry returns (F48, M16 appendix §A.4), shared by the AWS and
 * Cloudflare entries and `monitor serve`.
 *
 * @param report - the run's report.
 * @returns the check count, the failed count (`failed` only; a skipped check is not counted, so `failed: 0` does not
 *   mean the run passed: see `report.isFailing`), the checks the deadline cut off when there are any, the delivered Slack
 *   messages, the failed deliveries of every channel, whether the lease was held, and the heartbeat's status when
 *   the report has one.
 */
export function summariseRunOnce(report: IMonitorRunReport): IRunOnceSummary {
  const notRun = report.checks.filter(({ status }) => status === MonitorCheckStatus.notRun).length;
  return {
    checks: report.checks.length,
    failed: report.checks.filter(({ status }) => status === MonitorCheckStatus.failed).length,
    ...(notRun === 0 ? {} : { notRun }),
    messagesSent: report.notifications.filter(
      ({ status }) => status === MonitorNotificationStatus.sent,
    ).length,
    deliveriesFailed: (report.deliveries ?? []).filter(
      ({ status }) => status === DeliveryStatus.failed,
    ).length,
    isLeaseHeld: report.diagnostics.some(({ code }) => code === runLeaseHeldCode),
    ...(report.heartbeat === undefined || report.heartbeat === null
      ? {}
      : { heartbeat: report.heartbeat.status }),
  };
}
