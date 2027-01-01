import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ILocalDay } from '../interfaces/i-local-day.js';
import type { IUptimeDay } from '../interfaces/i-uptime-day.js';
import type { IUptimeHistory } from '../interfaces/i-uptime-history.js';
import type { IUptimeSpan } from '../interfaces/i-uptime-span.js';
import type { IUptimeStoredDay } from '../interfaces/i-uptime-stored-day.js';

const MS_PER_SECOND = 1_000;
const MS_PER_DAY = 86_400_000;

/**
 * How often the length of a status that goes on is counted anew. Each new figure is a new edition of the whole page. A quarter of an
 * hour is a hundredth of a per cent of 90 days, the smallest step a reader can see.
 */
const lastingStepMs = 900_000;

/**
 * Works out what each day of a component was like (F50, design part 2 §8.4).
 *
 * @remarks
 * Pure: the days are cut once by `LocalTimeService` and shared by every component of a page. A day is known or it is
 * not, as in Statuspage, whose start date and stored totals are whole days too (raw 15 §2.3). So a day that any span
 * touches counts in full. Otherwise a short incident filled in on a day without other spans would make that day 0%.
 *
 * **A status that goes on is counted up to the last full quarter of an hour,** the same one for every component and every
 * writer. Its day has its colour at once, and as soon as it has ended it counts to the millisecond.
 */
export class UptimeDayService {
  /**
   * @param history - the component's start date, spans and stored days.
   * @param days - the days to work out, next to each other, from `LocalTimeService`.
   * @returns one entry a day, in the order given.
   */
  workOutDays(history: IUptimeHistory, days: readonly ILocalDay[]): IUptimeDay[] {
    const storedDays = placeStoredDays(history.storedDays, days);
    return days.map((day, place) => {
      if (history.startDate !== null && day.date < history.startDate) return this.toUnknownDay(day);
      const stored = storedDays.get(place);
      return stored === undefined
        ? this.toSpanDay(day, history.spans)
        : this.toStoredDay(day, stored);
    });
  }

  /** @returns a day nothing is known about. */
  private toUnknownDay(day: ILocalDay): IUptimeDay {
    return { date: day.date, state: null, countedMs: 0, majorMs: 0, partialMs: 0 };
  }

  /** @returns the day a stored row describes; its outages are never longer than the day, which may have 23 hours. */
  private toStoredDay(day: ILocalDay, stored: IUptimeStoredDay): IUptimeDay {
    const countedMs = day.lengthMs;
    const majorMs = Math.min(stored.majorSeconds * MS_PER_SECOND, countedMs);
    const partialMs = Math.min(stored.partialSeconds * MS_PER_SECOND, countedMs - majorMs);
    const outage = partialMs > 0 ? ComponentStatus.partialOutage : ComponentStatus.operational;
    const state = majorMs > 0 ? ComponentStatus.majorOutage : outage;
    return { date: day.date, state, countedMs, majorMs, partialMs };
  }

  /** @returns the day the spans describe, or an unknown one when none touches it. */
  private toSpanDay(day: ILocalDay, spans: readonly IUptimeSpan[]): IUptimeDay {
    const shownMs = this.sumShownMs(day, spans);
    if (shownMs.size === 0) return this.toUnknownDay(day);
    const worst = (
      [
        ComponentStatus.majorOutage,
        ComponentStatus.partialOutage,
        ComponentStatus.degradedPerformance,
      ] as const
    ).find((status) => shownMs.has(status));
    return {
      date: day.date,
      state: worst ?? ComponentStatus.operational,
      countedMs: day.lengthMs,
      majorMs: shownMs.get(ComponentStatus.majorOutage) ?? 0,
      partialMs: shownMs.get(ComponentStatus.partialOutage) ?? 0,
    };
  }

  /** @returns how long each status was shown on the day; a status that was not has no entry. */
  private sumShownMs(
    day: ILocalDay,
    spans: readonly IUptimeSpan[],
  ): ReadonlyMap<ComponentStatus, number> {
    const shownMs = new Map<ComponentStatus, number>();
    for (const span of spans) {
      const startedAt = Math.max(span.startedAt, day.startsAt);
      const overlapMs = Math.min(span.endedAt ?? day.endsAt, day.endsAt) - startedAt;
      if (overlapMs <= 0) continue;
      // Never nothing: a figure of 100% says that there was no outage. Midnight is a full quarter in every zone.
      const countedMs =
        span.endedAt === null
          ? Math.max(day.endsAt - (day.endsAt % lastingStepMs) - startedAt, 1)
          : overlapMs;
      shownMs.set(span.status, (shownMs.get(span.status) ?? 0) + countedMs);
    }
    return shownMs;
  }
}

/** @returns the stored totals by the place of their day among the days to work out. */
function placeStoredDays(
  storedDays: readonly IUptimeStoredDay[],
  days: readonly ILocalDay[],
): ReadonlyMap<number, IUptimeStoredDay> {
  const placed = new Map<number, IUptimeStoredDay>();
  const firstMs = Date.parse(days[0]?.date ?? '');
  for (const stored of storedDays) {
    const start = (Date.parse(stored.day) - firstMs) / MS_PER_DAY;
    const end = Math.min(start + (stored.dayCount ?? 1), days.length);
    for (let place = Math.max(start, 0); place < end; place += 1) placed.set(place, stored);
  }
  return placed;
}
