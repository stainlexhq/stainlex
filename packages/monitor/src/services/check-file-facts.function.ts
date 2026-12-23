import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';

/**
 * What a check file says about its check that a run result carries (ruling R35): the `description`, the schedule as
 * written and the `alerts:` names.
 *
 * @param file - the schema-validated check file.
 * @returns each field only when the file sets it, so a result for a bare file has none of them.
 */
export function toCheckFileFacts(
  file: IMonitorCheckFile,
): Pick<IMonitorCheckResult, 'description' | 'schedule' | 'alerts'> {
  const { description, alerts, schedule } = file;
  let scheduleLabel: string | undefined;
  if (schedule?.every !== undefined) {
    scheduleLabel = `every ${schedule.every}`;
  } else if (schedule?.cron !== undefined) {
    scheduleLabel = `cron ${schedule.cron}`;
  }
  return {
    ...(description === undefined ? {} : { description }),
    ...(scheduleLabel === undefined ? {} : { schedule: scheduleLabel }),
    ...(alerts === undefined ? {} : { alerts: [...alerts] }),
  };
}
