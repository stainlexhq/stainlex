import { PageTimeService, pageWords, readTypedDate, resolveDateTimeWords } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import type { ITypedDayReading } from '../interfaces/i-typed-day-reading.js';

const pageTime = new PageTimeService();

/** @returns a day the way we write it into a field (F50, look guide §8.1), such as `10 Jan 2027`. */
export function formatTypedDay(day: string): string {
  return `${pageTime.formatShortDay(day)} ${day.slice(0, 4)}`;
}

/**
 * Reads the day a component counts from, as a person typed it.
 *
 * @param text - what was typed; empty for no day.
 * @param atMs - now, in milliseconds since 1970.
 * @param timeZone - the page's time zone, whose days count.
 * @returns the day; or what is wrong with it. A day without a year is the next one, so it is asked for its year.
 */
export function readPastDay(text: string, atMs: number, timeZone: string): ITypedDayReading {
  if (text === '') {
    return { day: null };
  }
  const today = pageTime.toDay(atMs, timeZone);
  const [day, otherDay] = readTypedDate(text, today, pageWords.language);
  if (day === undefined) {
    return { day: null, error: resolveDateTimeWords(pageWords.language).unreadableDate(text) };
  }
  if (otherDay !== undefined) {
    return { day: null, error: componentWords.errors.dayTwoReadings };
  }
  return day > today
    ? { day: null, error: componentWords.errors.dayToCome(formatTypedDay(day)) }
    : { day };
}
