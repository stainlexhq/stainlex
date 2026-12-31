import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import type { IUptimeDay } from '../interfaces/i-uptime-day.js';
import type { IUptimeSpan } from '../interfaces/i-uptime-span.js';
import { LocalTimeService } from './local-time.service.js';
import { UptimeDayService } from './uptime-day.service.js';
import { UptimeService } from './uptime.service.js';

const MINUTE = 60_000;
const DAY_MINUTES = 1_440;
const STATUSES: readonly ComponentStatus[] = [
  ComponentStatus.operational,
  ComponentStatus.underMaintenance,
  ComponentStatus.degradedPerformance,
  ComponentStatus.partialOutage,
  ComponentStatus.majorOutage,
];
/** Each zone with a moment a few days after its clocks changed. */
const WINDOWS: ReadonlyArray<readonly [string, string]> = [
  ['Europe/London', '2025-04-01T09:17Z'],
  ['America/New_York', '2025-11-04T21:44Z'],
  ['Australia/Lord_Howe', '2025-10-07T03:05Z'],
  ['Australia/Lord_Howe', '2025-04-08T18:31Z'],
  ['America/Havana', '2025-03-11T04:59Z'],
  ['Asia/Kolkata', '2025-07-02T18:31Z'],
];

/** Gives whole numbers below a bound, the same ones for the same seed (a linear congruential generator). */
function createDice(seed: number): (bound: number) => number {
  let state = seed;
  return (bound) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % bound;
  };
}

/** Builds spans that follow each other from about six days before now, in whole minutes; the last one lasts. */
function buildRandomSpans(roll: (bound: number) => number, now: number): IUptimeSpan[] {
  const spans: IUptimeSpan[] = [];
  let startedAt = now - (4 * DAY_MINUTES + roll(3 * DAY_MINUTES)) * MINUTE;
  while (startedAt < now) {
    const endedAt = startedAt + (1 + roll(roll(2) === 0 ? 90 : 2_000)) * MINUTE;
    const status = STATUSES[roll(STATUSES.length)] ?? ComponentStatus.operational;
    spans.push({ status, startedAt, endedAt: endedAt >= now ? null : endedAt });
    startedAt = endedAt;
  }
  return spans;
}

/**
 * The slow second calculation: asks of every single minute which day it is in and what was shown. Of the outage that goes on it
 * counts the minutes before the last quarter of an hour, and a millisecond when there are none on that day.
 */
function countMinutes(spans: readonly IUptimeSpan[], zoneId: string, now: number): IUptimeDay[] {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: zoneId, dateStyle: 'short' });
  const minutesByDate = new Map<string, Array<ComponentStatus | null>>();
  const today = format.format(now - MINUTE);
  let tooNewCount = 0;
  for (let at = now - 9 * DAY_MINUTES * MINUTE; at < now + 2 * DAY_MINUTES * MINUTE; at += MINUTE) {
    const date = format.format(at);
    if (date > today) break;
    const span = spans.find((one) => one.startedAt <= at && at < (one.endedAt ?? now));
    minutesByDate.set(date, [...(minutesByDate.get(date) ?? []), span?.status ?? null]);
    const isTooNew = span?.endedAt === null && at >= now - (now % (15 * MINUTE));
    if (isTooNew) tooNewCount += 1;
  }
  return [...minutesByDate].slice(-7).map(([date, minutes]) => {
    const lasting = date === today ? spans.at(-1)?.status : undefined;
    const count = (status: ComponentStatus): number => {
      const shownCount = minutes.filter((shown) => shown === status).length;
      if (status !== lasting) return shownCount * MINUTE;
      return Math.max((shownCount - tooNewCount) * MINUTE, shownCount > 0 ? 1 : 0);
    };
    const isKnown = minutes.some((shown) => shown !== null);
    const worst = (
      [
        ComponentStatus.majorOutage,
        ComponentStatus.partialOutage,
        ComponentStatus.degradedPerformance,
      ] as const
    ).find((status) => count(status) > 0);
    return {
      date,
      state: isKnown ? (worst ?? ComponentStatus.operational) : null,
      countedMs: isKnown ? minutes.length * MINUTE : 0,
      majorMs: count(ComponentStatus.majorOutage),
      partialMs: count(ComponentStatus.partialOutage),
    };
  });
}

/** The formula as the design words it, in whole milliseconds so that nothing is rounded before the end. */
function percentOf(days: readonly IUptimeDay[]): number {
  let [length, major, partial] = [0, 0, 0];
  for (const day of days) {
    length += day.countedMs;
    major += day.majorMs;
    partial += day.partialMs;
  }
  const upTenths = 10 * length - 10 * major - 3 * partial;
  return Number((BigInt(upTenths) * 1_000n) / BigInt(length)) / 100;
}

describe('uptime against a second calculation', () => {
  it.each(WINDOWS)(
    'agrees minute by minute with random spans in %s before %s',
    (zoneId, nowText) => {
      const now = Date.parse(nowText);
      const clock: IClock = { now: () => new Date(now) };
      const days = new LocalTimeService(clock).cutLatestDays(7, now, zoneId);
      for (let seed = 1; seed <= 8; seed += 1) {
        const spans = buildRandomSpans(createDice(seed * 7_919), now);
        const expected = countMinutes(spans, zoneId, now);
        const actual = new UptimeDayService().workOutDays(
          { startDate: null, spans, storedDays: [] },
          days,
        );

        expect(actual, `seed ${String(seed)}`).toEqual(expected);
        expect(new UptimeService().workOutPercent(actual), `seed ${String(seed)}`).toBe(
          percentOf(expected),
        );
      }
    },
  );
});
