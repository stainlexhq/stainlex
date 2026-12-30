import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';

/**
 * Counts the checks the run's deadline cut off (F50, appendix 2 §G).
 *
 * @param report - the run's report.
 * @returns how many of its checks are `notRun`.
 */
export function countNotRun(report: IMonitorRunReport): number {
  return report.checks.filter(({ status }) => status === MonitorCheckStatus.notRun).length;
}

/**
 * The one heading of a run, for every report and message that has one (F50, appendix 2 §G).
 *
 * @param report - the run's report.
 * @returns `Run failed` when the run fails, whatever it did not reach; `Run incomplete` when it does not fail but some
 *   checks were not run, as nothing is known of those; else `Run passed`.
 */
export function describeRunVerdict(report: IMonitorRunReport): string {
  if (report.isFailing) {
    return 'Run failed';
  }
  return countNotRun(report) > 0 ? 'Run incomplete' : 'Run passed';
}
