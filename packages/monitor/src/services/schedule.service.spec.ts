import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { ILoadedSchedule } from '../interfaces/i-loaded-schedule.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import { ScheduleInvalidException } from '../exceptions/schedule-invalid.exception.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { ScheduleService } from './schedule.service.js';

const schedules = new ScheduleService();
const cron = (expression: string): ILoadedSchedule => ({ everyMs: null, cron: expression });
const every = (everyMs: number): ILoadedSchedule => ({ everyMs, cron: null });

/** A state entry of a check that last ran at the instant given. */
const entryOf = (name: string, lastRunAt: string): IMonitorCheckState => ({
  name,
  lastRunAt,
  lastStatus: MonitorCheckStatus.passed,
  consecutiveFailures: 0,
  failingSince: null,
  scheduleIntervalMs: null,
});

describe('ScheduleService', () => {
  it('starts the checks that never ran first, then the oldest last run, then by name (F50 task 1705)', () => {
    const state = {
      schemaVersion: 1 as const,
      checks: [
        entryOf('a', '2026-12-29T10:05:00.000Z'),
        entryOf('b', '2026-12-29T10:00:00.000Z'),
        entryOf('c', '2026-12-29T10:00:00.000Z'),
      ],
    };
    const step = '  - request: { method: GET, url: "http://127.0.0.1:1/" }';
    const directory = writeMonitorDirectory(
      Object.fromEntries(
        ['a', 'b', 'c', 'new-y', 'new-z'].map((name) => [
          `${name}.monitor.yml`,
          `name: ${name}
steps:
${step}
`,
        ]),
      ),
    );
    const checks = buildCheckFileLoader().load(directory).checks.toReversed();
    const ordered = schedules.orderByOldestRun(checks, state).map(({ file }) => file.name);
    expect(ordered).toEqual(['new-y', 'new-z', 'b', 'c', 'a']);
  });

  it('fires 3-59/5 at minute 3 and 8', () => {
    const first = schedules.nextFireAfter(cron('3-59/5 * * * *'), new Date('2026-12-11T10:00:00Z'));
    const second = schedules.nextFireAfter(cron('3-59/5 * * * *'), first);
    expect(first.toISOString()).toBe('2026-12-11T10:03:00.000Z');
    expect(second.toISOString()).toBe('2026-12-11T10:08:00.000Z');
  });

  it('is due at 4 min 50 s for a 5-minute check', () => {
    const lastRunAt = new Date('2026-12-11T10:00:00Z');
    expect(schedules.isDue(every(300_000), lastRunAt, new Date('2026-12-11T10:04:50Z'))).toBe(true);
    expect(schedules.isDue(every(300_000), lastRunAt, new Date('2026-12-11T10:04:29Z'))).toBe(
      false,
    );
    expect(schedules.isDue(cron('*/5 * * * *'), lastRunAt, new Date('2026-12-11T10:04:50Z'))).toBe(
      true,
    );
    expect(schedules.isDue(every(300_000), null, new Date('2026-12-11T10:00:00Z'))).toBe(true);
  });

  it('derives the cron interval from the next two fires', () => {
    const after = new Date('2026-12-11T10:00:00Z');
    expect(schedules.intervalMs(cron('3-59/5 * * * *'), after)).toBe(300_000);
    expect(schedules.intervalMs(cron('0 */6 * * *'), after)).toBe(21_600_000);
    expect(schedules.intervalMs(every(120_000), after)).toBe(120_000);
  });

  it.each([
    ['a check a minute, at least five minutes', every(60_000), '10:00', '29T10:05'],
    ['a check every ten minutes', every(600_000), '10:00', '29T10:30'],
    ['before the last run of the day', cron('*/5 9-16 * * *'), '16:50', '29T17:05'],
    ['after it, so over the night', cron('*/5 9-16 * * *'), '16:55', '30T09:10'],
    ['a run a day, by two hours', cron('0 3 * * *'), '03:00', '30T05:00'],
    ['a moment just before the next run', cron('0 * * * *'), '10:59', '29T13:00'],
  ])('knows by when the next run is due: %s (F50 task 1763)', (_name, schedule, time, by) => {
    const after = new Date(`2026-12-29T${time}:00.000Z`);
    expect(schedules.latestNextRun(schedule, after, null).toISOString()).toBe(
      `2026-12-${by}:00.000Z`,
    );
  });

  it('gives a runner that comes less often than the check two more turns (F50 task 1763)', () => {
    const after = new Date('2026-12-29T00:00:00.000Z');
    const latestAt = (runnerIntervalMs: number): string =>
      schedules.latestNextRun(every(60_000), after, runnerIntervalMs).toISOString();
    expect(latestAt(15 * 60_000)).toBe('2026-12-29T00:45:00.000Z');
    expect(latestAt(6 * 60 * 60_000)).toBe('2026-12-29T18:00:00.000Z');
  });

  it('waits over a weekend for the next run (F50 task 1763)', () => {
    const friday = new Date('2027-01-01T17:00:00.000Z');
    expect(schedules.latestNextRun(cron('0 9-17 * * 1-5'), friday, null).toISOString()).toBe(
      '2027-01-04T11:00:00.000Z',
    );
  });

  it('refuses 0 0 31 2 *, which never fires', () => {
    expect(schedules.validateCron('0 0 31 2 *')).toMatch(/never fires/);
    expect(() => schedules.nextFireAfter(cron('0 0 31 2 *'), new Date())).toThrow(
      ScheduleInvalidException,
    );
  });

  it('refuses what is outside five numeric fields and accepts the rest', () => {
    expect(schedules.validateCron('*/5 * * *')).toMatch(/five fields/);
    expect(schedules.validateCron('0 0 * * * *')).toMatch(/five fields/);
    expect(schedules.validateCron('0 0 L * *')).toMatch(/numbers/);
    expect(schedules.validateCron('0 0 * * MON')).toMatch(/numbers/);
    expect(schedules.validateCron('0 0 * * 1#2')).toMatch(/numbers/);
    expect(schedules.validateCron('61 * * * *')).not.toBeNull();
    expect(schedules.validateCron('0 0 29 2 *')).toBeNull();
    expect(schedules.validateCron('3-59/5 * * * *')).toBeNull();
    expect(schedules.validateCron('0,30 9-17 * * 1-5')).toBeNull();
  });
});
