import type { IUptimeDay } from '../interfaces/i-uptime-day.js';
import type { IUptimeMonth } from '../interfaces/i-uptime-month.js';

/** What an outage of each kind takes off, in tenths of its length: Statuspage's fixed weights (raw 15 §2.3). */
const MAJOR_TENTHS = 10;
const PARTIAL_TENTHS = 3;
/** 100% in the unit the figures are rounded to, a hundredth of a per cent. */
const FULL_HUNDREDTHS = 10_000;
const HUNDREDTHS_PER_PERCENT = 100;

/**
 * Works out uptime figures from days, in Statuspage's formula: a major outage counts in full, a partial outage at 30%,
 * degraded performance and maintenance not at all (F50, design part 2 §8.4; raw 15 §2.3).
 *
 * @remarks
 * Figures are in per cent and **rounded down** to two decimals, so 100 always means that no outage was counted. Statuspage
 * does the same: its recorded figures say 99.99 for 136 seconds in 90 days, which is 99.998 (task 1800). The sums are whole
 * numbers throughout, so the last decimal never depends on floating-point error.
 */
export class UptimeService {
  /**
   * @param days - a component's days, such as the 90 on the front page.
   * @returns the uptime in per cent, or `null` when no day has information.
   */
  workOutPercent(days: readonly IUptimeDay[]): number | null {
    let countedMs = 0;
    let lostTenthsMs = 0;
    for (const day of days) {
      countedMs += day.countedMs;
      lostTenthsMs += day.majorMs * MAJOR_TENTHS + day.partialMs * PARTIAL_TENTHS;
    }
    if (countedMs === 0) return null;
    const upTenthsMs = countedMs * MAJOR_TENTHS - lostTenthsMs;
    return this.toPercent(upTenthsMs * (FULL_HUNDREDTHS / MAJOR_TENTHS), countedMs);
  }

  /**
   * @param days - a component's days, oldest first.
   * @returns one figure for each month the days touch, oldest first.
   */
  workOutMonths(days: readonly IUptimeDay[]): IUptimeMonth[] {
    const daysByMonth = new Map<string, IUptimeDay[]>();
    for (const day of days) {
      const month = day.date.slice(0, 7);
      const daysOfMonth = daysByMonth.get(month) ?? [];
      daysOfMonth.push(day);
      daysByMonth.set(month, daysOfMonth);
    }
    return [...daysByMonth].map(([month, daysOfMonth]) => ({
      month,
      percent: this.workOutPercent(daysOfMonth),
    }));
  }

  /**
   * Works out a group as the average of its components, as Statuspage does (raw 15 §2.3).
   *
   * @param percents - the figures of the group's components that show their uptime. They are the figures on the page, so
   * a reader can check the average.
   * @returns the average in per cent, or `null` when no component has a figure.
   */
  workOutGroupPercent(percents: ReadonlyArray<number | null>): number | null {
    const known = percents.filter((percent) => percent !== null);
    if (known.length === 0) return null;
    const hundredths = known.map((percent) => Math.round(percent * HUNDREDTHS_PER_PERCENT));
    return this.toPercent(
      hundredths.reduce((sum, one) => sum + one, 0),
      known.length,
    );
  }

  /** @returns a quotient of whole numbers, in hundredths of a per cent, rounded down and given in per cent. */
  private toPercent(dividend: number, divisor: number): number {
    return (dividend - (dividend % divisor)) / divisor / HUNDREDTHS_PER_PERCENT;
  }
}
