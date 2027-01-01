import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedSchedule } from '../interfaces/i-mapped-schedule.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorScheduleConfig } from '../interfaces/i-monitor-schedule-config.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeSchedule } from '../interfaces/i-runscope-schedule.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopeEnvironmentMapperService } from './runscope-environment-mapper.service.js';
import type { ScheduleService } from './schedule.service.js';

/** A Runscope interval: a count and a unit (`30s`, `1m`, `1h`, `1d`, `1w`, `1mo`); the spellings are UNCONFIRMED. */
const intervalPattern = /^([1-9]\d*)(s|m|h|d|w|mo)$/;

/** The largest `every` per unit the check-file schema accepts (appendix A.1: 1m to 1440m, 1h to 24h, 1d). */
const everyLimits: ReadonlyMap<string, number> = new Map([
  ['m', 1440],
  ['h', 24],
  ['d', 1],
]);

/**
 * The cron a weekly or monthly schedule becomes: Sunday, and the first of the month, at 00:00 UTC. Runscope's
 * anchor day and time are UNCONFIRMED, so the item asks the user to set them.
 */
const calendarCrons: ReadonlyMap<string, string> = new Map([
  ['w', '0 0 * * 0'],
  ['mo', '0 0 1 * *'],
]);

/** Seconds in a minute. */
const secondsPerMinute = 60;

/** Maps a Runscope schedule to a check's `schedule` and `environment` (mapping page section 8). */
export class RunscopeScheduleMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param scheduleService - validates a cron expression as the runner reads it.
   * @param environmentMapper - names the schedule's environment as the environments file does.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly scheduleService: ScheduleService,
    private readonly environmentMapper: RunscopeEnvironmentMapperService,
  ) {}

  /**
   * Maps one schedule. An interval of seconds rounds up to whole minutes (30 s becomes `every: 1m`, with changes);
   * minutes, hours and one day are kept; weekly and monthly become cron; a cron schedule is kept when it is valid.
   * `schedule_uuid` is not kept. A pause per shared environment has no known field and is not read
   * (`environment.field:pause` in `fixture-assumptions.json`).
   *
   * @param schedule - the Runscope schedule.
   * @param environments - every environment of the import source, where `environment_id` is looked up.
   * @param site - the schedule's site.
   * @returns the schedule and environment, or `null` when the schedule cannot be written, with every finding.
   */
  mapSchedule(
    schedule: IRunscopeSchedule,
    environments: readonly IRunscopeEnvironment[],
    site: IImportSite,
  ): IMappedValue<IMappedSchedule> {
    const timing =
      schedule.cron === undefined
        ? this.mapInterval(schedule.interval, this.itemBuilder.child(site, 'interval'))
        : this.mapCron(schedule.cron, this.itemBuilder.child(site, 'cron'));
    const environment = this.mapEnvironment(schedule.environment_id, environments, site);
    const items = [...timing.items, ...environment.items];
    if (timing.value === null) {
      return { value: null, items };
    }
    return { value: { schedule: timing.value, environment: environment.value }, items };
  }

  private mapCron(cron: string, at: IImportSite): IMappedValue<IMonitorScheduleConfig> {
    const problem = this.scheduleService.validateCron(cron);
    if (problem !== null) {
      return {
        value: null,
        items: [this.itemBuilder.manual(at, problem, 'Rewrite the cron by hand.')],
      };
    }
    return {
      value: { cron },
      items: [this.itemBuilder.exact(at, 'The cron schedule is kept; both read it in UTC.')],
    };
  }

  private mapInterval(
    interval: string | undefined,
    at: IImportSite,
  ): IMappedValue<IMonitorScheduleConfig> {
    const match = intervalPattern.exec(interval ?? '');
    if (match === null) {
      return this.reportInterval(interval, at);
    }
    const count = Number(match[1]);
    const unit = match[2] ?? '';
    if (unit === 's') {
      return this.mapSeconds(count, at);
    }
    const cron = calendarCrons.get(unit);
    if (cron !== undefined && count === 1) {
      return this.mapCalendar(match[0], cron, at);
    }
    return this.mapEvery(count, unit, at);
  }

  private mapEvery(
    count: number,
    unit: string,
    at: IImportSite,
  ): IMappedValue<IMonitorScheduleConfig> {
    const every = `${count}${unit}`;
    if (count > (everyLimits.get(unit) ?? 0)) {
      return this.reportInterval(every, at);
    }
    const reason = `The interval "${every}" is every: ${every}.`;
    return {
      value: { every },
      items: [this.itemBuilder.exact(at, reason, runscopeConfirmNameAction)],
    };
  }

  private mapSeconds(seconds: number, at: IImportSite): IMappedValue<IMonitorScheduleConfig> {
    const minutes = Math.ceil(seconds / secondsPerMinute);
    if (minutes > (everyLimits.get('m') ?? 0)) {
      return this.reportInterval(`${seconds}s`, at);
    }
    const every = `${minutes}m`;
    const item =
      seconds % secondsPerMinute === 0
        ? this.itemBuilder.exact(at, `${seconds} s is every: ${every}.`, runscopeConfirmNameAction)
        : this.itemBuilder.withChanges(
            at,
            `${seconds} s rounds up to every: ${every}: stainlex schedules whole minutes.`,
            runscopeConfirmNameAction,
          );
    return { value: { every }, items: [item] };
  }

  private mapCalendar(
    interval: string,
    cron: string,
    at: IImportSite,
  ): IMappedValue<IMonitorScheduleConfig> {
    const reason = `The interval "${interval}" becomes cron "${cron}" (UTC); Runscope's anchor day and time could not be checked.`;
    const action = 'Set the cron to the day and time the test ran in Runscope.';
    return { value: { cron }, items: [this.itemBuilder.withChanges(at, reason, action)] };
  }

  private reportInterval(
    interval: string | undefined,
    at: IImportSite,
  ): IMappedValue<IMonitorScheduleConfig> {
    const reason = `The interval "${String(interval)}" is missing or not one stainlex can write: every takes 1m to 1440m, 1h to 24h or 1d.`;
    return {
      value: null,
      items: [this.itemBuilder.manual(at, reason, 'Write the schedule by hand.')],
    };
  }

  private mapEnvironment(
    environmentId: string | undefined,
    environments: readonly IRunscopeEnvironment[],
    site: IImportSite,
  ): IMappedValue<string> {
    if (environmentId === undefined) {
      return { value: null, items: [] };
    }
    const at = this.itemBuilder.child(site, 'environment_id');
    const environment = environments.find((candidate) => candidate.id === environmentId);
    const name = environment === undefined ? null : this.environmentMapper.resolveName(environment);
    if (name === null) {
      const reason = `The schedule's environment "${environmentId}" is not in the import source.`;
      const action = "Import the environment too, or set the check's environment by hand.";
      return { value: null, items: [this.itemBuilder.manual(at, reason, action)] };
    }
    const item: IImportItem = this.itemBuilder.exact(
      at,
      `The schedule's environment becomes environment: ${name}.`,
    );
    return { value: name, items: [item] };
  }
}
