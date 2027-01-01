import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import type { IUptimeDay } from '../interfaces/i-uptime-day.js';
import type { IUptimeHistory } from '../interfaces/i-uptime-history.js';
import type { IUptimeSpan } from '../interfaces/i-uptime-span.js';
import { LocalTimeService } from './local-time.service.js';
import { UptimeDayService } from './uptime-day.service.js';
import { UptimeService } from './uptime.service.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const clock: IClock = { now: () => new Date('2025-06-10T12:00:00.000Z') };
const now = clock.now().getTime();
const localTimes = new LocalTimeService(clock);
const uptimeDays = new UptimeDayService();
const uptime = new UptimeService();

/** Builds a span from two UTC times; no end means it lasts. */
function buildSpan(status: ComponentStatus, start: string, end?: string): IUptimeSpan {
  return {
    status,
    startedAt: Date.parse(start),
    endedAt: end === undefined ? null : Date.parse(end),
  };
}

/** Builds a component that was up since 2020 but for one stretch. */
function buildHistory(status: ComponentStatus, start: string, end: string): IUptimeHistory {
  return {
    startDate: null,
    storedDays: [],
    spans: [
      buildSpan(ComponentStatus.operational, '2020-01-01T00:00Z', start),
      buildSpan(status, start, end),
      buildSpan(ComponentStatus.operational, end),
    ],
  };
}

/** Works out the newest days of a history. */
function workOutLatest(history: IUptimeHistory, count: number, zoneId = 'UTC'): IUptimeDay[] {
  return uptimeDays.workOutDays(history, localTimes.cutLatestDays(count, now, zoneId));
}

/** Works out the one day of a history that a date names. */
function workOutDate(history: IUptimeHistory, date: string, zoneId: string): IUptimeDay[] {
  return uptimeDays
    .workOutDays(history, localTimes.cutDaysSince(date, now, zoneId))
    .filter((day) => day.date === date);
}

describe('UptimeService', () => {
  describe('the formula', () => {
    it('counts a partial outage at 30 per cent', () => {
      const partial = buildHistory(
        ComponentStatus.partialOutage,
        '2025-06-09T00:00Z',
        '2025-06-09T10:00Z',
      );
      const major = buildHistory(
        ComponentStatus.majorOutage,
        '2025-06-09T00:00Z',
        '2025-06-09T03:00Z',
      );

      expect(uptime.workOutPercent(workOutDate(partial, '2025-06-09', 'UTC'))).toBe(87.5);
      expect(uptime.workOutPercent(workOutDate(major, '2025-06-09', 'UTC'))).toBe(87.5);
    });

    it.each([ComponentStatus.underMaintenance, ComponentStatus.degradedPerformance] as const)(
      'takes nothing off for %s',
      (status) => {
        const history = buildHistory(status, '2025-06-01T00:00Z', '2025-06-09T00:00Z');

        expect(uptime.workOutPercent(workOutLatest(history, 90))).toBe(100);
      },
    );

    it('counts nothing for maintenance', () => {
      const history = buildHistory(
        ComponentStatus.underMaintenance,
        '2025-06-09T00:00Z',
        '2025-06-10T00:00Z',
      );
      const days = workOutDate(history, '2025-06-09', 'UTC');

      expect(days).toEqual([
        {
          date: '2025-06-09',
          state: ComponentStatus.operational,
          countedMs: DAY,
          majorMs: 0,
          partialMs: 0,
        },
      ]);
      expect(uptime.workOutPercent(days)).toBe(100);
    });

    it('never says 100 when there was an outage, however short', () => {
      const start = Date.parse('2025-06-01T00:00Z');
      const end = new Date(start + 1).toISOString();
      const history = buildHistory(ComponentStatus.partialOutage, '2025-06-01T00:00Z', end);
      const percent = uptime.workOutPercent(workOutLatest(history, 90));

      expect(percent).toBe(99.99);
      expect(uptime.workOutGroupPercent([...Array<number>(1_099).fill(100), percent])).toBe(99.99);
    });

    it('gives 0 for an outage that fills every day', () => {
      const history = buildHistory(
        ComponentStatus.majorOutage,
        '2020-02-01T00:00Z',
        '2025-06-10T12:00Z',
      );

      // Today is not over, so an outage has not filled it yet.
      expect(uptime.workOutPercent(workOutLatest(history, 91).slice(0, -1))).toBe(0);
    });
  });

  describe('the days', () => {
    it('cuts days in the page zone on a 23-hour day', () => {
      // London 2025-03-30 runs from 00:00 UTC to 23:00 UTC; the last hour of the outage is the next day's.
      const history = buildHistory(
        ComponentStatus.majorOutage,
        '2025-03-30T11:30Z',
        '2025-03-31T00:00Z',
      );
      const [changeDay] = workOutDate(history, '2025-03-30', 'Europe/London');
      const [nextDay] = workOutDate(history, '2025-03-31', 'Europe/London');

      expect(changeDay).toMatchObject({ countedMs: 23 * HOUR, majorMs: 11.5 * HOUR });
      expect(nextDay).toMatchObject({ countedMs: 24 * HOUR, majorMs: HOUR });
      expect(uptime.workOutPercent(changeDay ? [changeDay] : [])).toBe(50);
    });

    it('leaves days before the start date grey', () => {
      const history: IUptimeHistory = {
        ...buildHistory(ComponentStatus.majorOutage, '2025-06-07T00:00Z', '2025-06-08T00:00Z'),
        startDate: '2025-06-08',
        storedDays: [{ day: '2025-06-06', majorSeconds: 60, partialSeconds: 0 }],
      };
      const days = workOutLatest(history, 5);

      expect(days.map((day) => day.state)).toEqual([
        null,
        null,
        ComponentStatus.operational,
        ComponentStatus.operational,
        ComponentStatus.operational,
      ]);
      expect(uptime.workOutPercent(days)).toBe(100);
    });

    it('leaves a day with no information grey, and gives no figure when there is no other', () => {
      const history: IUptimeHistory = {
        startDate: null,
        storedDays: [],
        spans: [buildSpan(ComponentStatus.operational, '2025-06-10T08:00Z')],
      };
      const days = workOutLatest(history, 2);

      expect(days.map((day) => day.state)).toEqual([null, ComponentStatus.operational]);
      expect(uptime.workOutPercent(days.slice(0, 1))).toBeNull();
    });

    it('counts what happened today up to now, against the whole day', () => {
      const history: IUptimeHistory = {
        startDate: null,
        storedDays: [],
        spans: [
          buildSpan(ComponentStatus.operational, '2025-06-01T00:00Z', '2025-06-10T06:00Z'),
          buildSpan(ComponentStatus.majorOutage, '2025-06-10T06:00Z'),
        ],
      };

      expect(workOutLatest(history, 1)).toEqual([
        {
          date: '2025-06-10',
          state: ComponentStatus.majorOutage,
          countedMs: DAY,
          majorMs: 6 * HOUR,
          partialMs: 0,
        },
      ]);
    });

    describe('an outage that goes on', () => {
      const down = (start: string, end?: string): IUptimeHistory => ({
        startDate: null,
        storedDays: [],
        spans: [
          buildSpan(ComponentStatus.operational, '2020-01-01T00:00Z', start),
          buildSpan(ComponentStatus.majorOutage, start, end),
          ...(end === undefined ? [] : [buildSpan(ComponentStatus.operational, end)]),
        ],
      });
      const workOutAt = (history: IUptimeHistory, time: string): IUptimeDay[] =>
        uptimeDays.workOutDays(history, localTimes.cutLatestDays(1, Date.parse(time), 'UTC'));

      it('is counted up to the last quarter of an hour, so that a figure moves four times an hour', () => {
        const history = down('2025-06-10T06:02Z');
        const minutesAt = (time: string): number =>
          (workOutAt(history, `2025-06-10T${time}Z`)[0]?.majorMs ?? 0) / MINUTE;

        expect(['06:15', '06:16', '06:29'].map(minutesAt)).toEqual([13, 13, 13]);
        expect(['06:30', '06:44', '07:00'].map(minutesAt)).toEqual([28, 28, 58]);
      });

      it.each([
        ['when it has just begun', '2025-06-10T06:02Z', '2025-06-10T06:03Z'],
        ['just after midnight', '2025-06-09T23:00Z', '2025-06-10T00:07Z'],
      ])('colours the day and takes something off %s', (_name, start, time) => {
        const days = workOutAt(down(start), time);

        expect(days[0]?.state).toBe(ComponentStatus.majorOutage);
        expect(uptime.workOutPercent(days)).toBe(99.99);
      });

      it('is counted to the millisecond once it is over', () => {
        const history = down('2025-06-10T06:02Z', '2025-06-10T06:09Z');

        expect(workOutAt(history, '2025-06-10T06:10Z')[0]?.majorMs).toBe(7 * MINUTE);
        expect(workOutAt(history, '2025-06-10T07:10Z')).toEqual(
          workOutAt(history, '2025-06-10T06:10Z'),
        );
      });
    });

    it('has no information on a day that begins this very moment', () => {
      const midnight = Date.parse('2025-06-10T00:00Z');
      const history: IUptimeHistory = {
        startDate: null,
        storedDays: [],
        spans: [buildSpan(ComponentStatus.majorOutage, '2025-06-09T12:00Z')],
      };
      const days = uptimeDays.workOutDays(history, localTimes.cutLatestDays(2, midnight, 'UTC'));

      expect(days.map((day) => day.state)).toEqual([ComponentStatus.majorOutage, null]);
      expect(uptime.workOutPercent(days)).toBe(50);
    });

    it('lets a stored day win over the spans of that day', () => {
      const history: IUptimeHistory = {
        ...buildHistory(ComponentStatus.majorOutage, '2025-06-08T00:00Z', '2025-06-10T00:00Z'),
        storedDays: [
          { day: '2025-06-08', majorSeconds: 0, partialSeconds: 0 },
          { day: '2025-06-09', majorSeconds: 0, partialSeconds: 3_600 },
        ],
      };

      expect(workOutLatest(history, 3)).toMatchObject([
        { state: ComponentStatus.operational, majorMs: 0, partialMs: 0 },
        { state: ComponentStatus.partialOutage, majorMs: 0, partialMs: HOUR },
        { state: ComponentStatus.operational },
      ]);
    });

    it('never takes more off for a stored day than the day is long', () => {
      const history: IUptimeHistory = {
        startDate: null,
        spans: [],
        storedDays: [{ day: '2025-03-30', majorSeconds: 72_000, partialSeconds: 86_400 }],
      };

      expect(workOutDate(history, '2025-03-30', 'Europe/London')).toMatchObject([
        { countedMs: 23 * HOUR, majorMs: 20 * HOUR, partialMs: 3 * HOUR },
      ]);
    });

    it('shows the worst state a day had', () => {
      const history: IUptimeHistory = {
        startDate: null,
        storedDays: [],
        spans: [
          buildSpan(ComponentStatus.partialOutage, '2025-06-09T00:00Z', '2025-06-09T01:00Z'),
          buildSpan(ComponentStatus.degradedPerformance, '2025-06-09T01:00Z', '2025-06-10T01:00Z'),
          buildSpan(ComponentStatus.underMaintenance, '2025-06-10T01:00Z'),
        ],
      };

      expect(workOutLatest(history, 2).map((day) => day.state)).toEqual([
        ComponentStatus.partialOutage,
        ComponentStatus.degradedPerformance,
      ]);
    });
  });

  describe('months and groups', () => {
    it('gives each month its own figure', () => {
      // April has 30 days: three days of major outage are a tenth of it.
      const history: IUptimeHistory = {
        ...buildHistory(ComponentStatus.majorOutage, '2025-04-10T00:00Z', '2025-04-13T00:00Z'),
        startDate: '2025-04-01',
      };
      const days = uptimeDays.workOutDays(
        history,
        localTimes.cutDaysSince('2025-03-01', now, 'UTC'),
      );

      expect(uptime.workOutMonths(days)).toEqual([
        { month: '2025-03', percent: null },
        { month: '2025-04', percent: 90 },
        { month: '2025-05', percent: 100 },
        { month: '2025-06', percent: 100 },
      ]);
    });

    it('works out a group from its components', () => {
      expect(uptime.workOutGroupPercent([100, 99.5, 98.02])).toBe(99.17);
      expect(uptime.workOutGroupPercent([100, null, 50])).toBe(75);
      expect(uptime.workOutGroupPercent([null, null])).toBeNull();
      expect(uptime.workOutGroupPercent([])).toBeNull();
    });
  });
});
