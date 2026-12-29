import { PageTimeService } from '@stainlex/status';

import { incidentWords } from '../constants/incident-words.constant.js';
import type { ITypedTime } from '../interfaces/i-typed-time.js';

const pageTime = new PageTimeService();
const minuteMs = 60_000;
const minutesInHour = 60;
const minutesInDay = 24 * minutesInHour;

/** @returns the city of a zone, such as `London`; the zone's own name when it has none, such as `UTC`. */
export function formatPlace(timeZone: string): string {
  return timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ');
}

/**
 * Writes a moment for a list or a heading.
 *
 * @param atMs - the moment, in milliseconds since 1970.
 * @param nowMs - now. The year is named only when it is another one.
 * @param timeZone - the page's zone.
 * @returns `29 Dec, 14:12`, or `29 Dec 2025, 14:12`.
 */
export function formatDayAndClock(atMs: number, nowMs: number, timeZone: string): string {
  const day = pageTime.toDay(atMs, timeZone);
  const year = day.slice(0, 4);
  const isThisYear = year === pageTime.toDay(nowMs, timeZone).slice(0, 4);
  const dayText = `${pageTime.formatShortDay(day)}${isThisYear ? '' : ` ${year}`}`;
  return `${dayText}, ${pageTime.formatClock(atMs, timeZone)}`;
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

/** @returns a length in its two largest units, such as `53 minutes`, `2 hours 5 minutes` or `3 days 1 hour`. */
export function formatLength(lengthMs: number): string {
  const { count } = incidentWords;
  const minutes = Math.max(1, Math.round(lengthMs / minuteMs));
  const [days, hours] = [Math.floor(minutes / minutesInDay), Math.floor(minutes / minutesInHour)];
  if (days > 0) {
    return joinUnits(count(days, 'day'), hours % 24, 'hour');
  }
  return hours > 0
    ? joinUnits(count(hours, 'hour'), minutes % minutesInHour, 'minute')
    : count(minutes, 'minute');
}

/** @returns the larger unit, and the smaller one behind it unless it is zero. */
function joinUnits(larger: string, smaller: number, noun: string): string {
  return smaller === 0 ? larger : `${larger} ${incidentWords.count(smaller, noun)}`;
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
