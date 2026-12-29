import { PageTimeService } from '@stainlex/status';

import { formatDayAndClock } from '../browser/format-day-and-clock.js';
import { formatLength } from '../browser/format-length.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

export { formatDayAndClock } from '../browser/format-day-and-clock.js';

const pageTime = new PageTimeService();

/** @returns the city of a zone, such as `London`; the zone's own name when it has none, such as `UTC`. */
export function formatPlace(timeZone: string): string {
  return timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ');
}

/** @returns `14:26` beside a moment of the same day, and `30 Dec, 09:12` beside one of another day. */
export function formatClockBeside(atMs: number, besideMs: number, timeZone: string): string {
  const isSameDay = pageTime.toDay(atMs, timeZone) === pageTime.toDay(besideMs, timeZone);
  return isSameDay
    ? pageTime.formatClock(atMs, timeZone)
    : formatDayAndClock(atMs, besideMs, timeZone);
}

/** @returns the day of a moment, such as `30 Dec`, when it is not the day of the other one; else `null`. */
export function formatOtherDay(atMs: number, besideMs: number, timeZone: string): string | null {
  const day = pageTime.toDay(atMs, timeZone);
  return day === pageTime.toDay(besideMs, timeZone) ? null : pageTime.formatShortDay(day);
}

/**
 * Draws how long ago something was, or for how long it has gone on.
 *
 * @param sinceMs - when it was.
 * @param nowMs - now.
 * @returns the length. The script of the admin keeps it right while the screen stays open.
 */
export function renderElapsed(sinceMs: number, nowMs: number): SafeHtml {
  const elapsedMs = Math.max(0, nowMs - sinceMs);
  return safeHtml`<span data-elapsed="${elapsedMs}">${formatLength(elapsedMs)}</span>`;
}

/** @returns a day as we write it into a field (F50, look guide §8.1), such as `10 Jan 2027`. */
export function toDayField(day: string): string {
  return `${pageTime.formatShortDay(day)} ${day.slice(0, 4)}`;
}

/** @returns a moment as we write it into two fields; empty ones for no moment. */
export function toTypedTime(atMs: number | null, timeZone: string): ITypedTime {
  return atMs === null
    ? { dateText: '', timeText: '' }
    : {
        dateText: toDayField(pageTime.toDay(atMs, timeZone)),
        timeText: pageTime.formatClock(atMs, timeZone),
      };
}
