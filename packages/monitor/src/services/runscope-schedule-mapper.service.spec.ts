import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedSchedule } from '../interfaces/i-mapped-schedule.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeSchedule } from '../interfaces/i-runscope-schedule.js';
import { scheduleMapper } from './runscope-mapper.spec-support.js';

const site: IImportSite = { testName: 'checkout', stepIndex: null, sourcePath: '/schedules/0' };
const environments: IRunscopeEnvironment[] = [
  { id: 'env-production', name: 'Production', initial_variables: {} },
];
const map = (schedule: IRunscopeSchedule): IMappedValue<IMappedSchedule> =>
  scheduleMapper.mapSchedule(schedule, environments, site);

describe('RunscopeScheduleMapperService (mapping page section 8)', () => {
  it('maps a 30 s interval to every: 1m, with changes', () => {
    const mapped = map({ interval: '30s' });
    expect(mapped.value?.schedule).toEqual({ every: '1m' });
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/schedules/0/interval',
      conversion: ImportConversion.withChanges,
    });
  });

  it.each([
    ['1m', '1m'],
    ['15m', '15m'],
    ['1h', '1h'],
    ['1d', '1d'],
  ])('maps the interval %s to every: %s', (interval, every) => {
    const mapped = map({ interval });
    expect(mapped.value?.schedule).toEqual({ every });
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.exact);
    expect(mapped.items[0]?.reason).toBe(`The interval "${interval}" is every: ${every}.`);
  });

  it('maps weekly and monthly schedules to cron, with changes', () => {
    const weekly = map({ interval: '1w' });
    expect(weekly.value?.schedule).toEqual({ cron: '0 0 * * 0' });
    expect(weekly.items[0]?.conversion).toBe(ImportConversion.withChanges);
    expect(weekly.items[0]?.action).toContain('day and time');
    const monthly = map({ interval: '1mo' });
    expect(monthly.value?.schedule).toEqual({ cron: '0 0 1 * *' });
    expect(monthly.items[0]?.conversion).toBe(ImportConversion.withChanges);
  });

  it('keeps a UTC cron schedule as exact', () => {
    const mapped = map({ cron: '*/15 * * * *' });
    expect(mapped.value?.schedule).toEqual({ cron: '*/15 * * * *' });
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.exact);
  });

  it('reports a cron schedule stainlex cannot read as manual', () => {
    const mapped = map({ cron: '0 0 L * *' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
  });

  it.each(['2d', '25h', '2w', 'hourly', '0m'])(
    'reports the interval %s, which every cannot hold, as manual',
    (interval) => {
      const mapped = map({ interval });
      expect(mapped.value).toBeNull();
      expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    },
  );

  it("maps a schedule tied to an environment to the check's environment as exact", () => {
    const mapped = map({ interval: '1h', environment_id: 'env-production' });
    expect(mapped.value?.environment).toBe('Production');
    const item = mapped.items.find((entry) => entry.sourcePath === '/schedules/0/environment_id');
    expect(item?.conversion).toBe(ImportConversion.exact);
    const missing = map({ interval: '1h', environment_id: 'env-gone' });
    expect(missing.value?.environment).toBeNull();
    expect(missing.items[1]?.conversion).toBe(ImportConversion.manual);
  });

  it('does not keep schedule_uuid', () => {
    const mapped = map({ schedule_uuid: '00000000-0000-4000-8000-00000000b001', interval: '1m' });
    expect(JSON.stringify(mapped)).not.toContain('00000000-0000-4000-8000-00000000b001');
    expect(mapped.items).toHaveLength(1);
  });
});
