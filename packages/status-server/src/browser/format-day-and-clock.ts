import { PageTimeService } from '@stainlex/status/preview';

const pageTime = new PageTimeService();

/**
 * Writes a moment for a list or a heading. The server and the admin's script both do it.
 *
 * @param atMs - the moment, in milliseconds since 1970.
 * @param nowMs - now. The year is named only when it is another one.
 * @param timeZone - the zone to write it in.
 * @returns `29 Dec, 14:12`, or `29 Dec 2025, 14:12`.
 */
export function formatDayAndClock(atMs: number, nowMs: number, timeZone: string): string {
  const day = pageTime.toDay(atMs, timeZone);
  const year = day.slice(0, 4);
  const isThisYear = year === pageTime.toDay(nowMs, timeZone).slice(0, 4);
  const dayText = `${pageTime.formatShortDay(day)}${isThisYear ? '' : ` ${year}`}`;
  return `${dayText}, ${pageTime.formatClock(atMs, timeZone)}`;
}
