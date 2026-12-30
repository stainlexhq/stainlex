import type { IDayNames } from './i-day-names.js';

/**
 * Every word a person reads about typed dates and times, in one language (F50, look guide §8.1).
 *
 * @remarks
 * Whole sentences, not pieces to be joined, because the order of the words differs between languages.
 */
export interface IDateTimeWords {
  /** The language of these words, for the names of months and weekdays beside them. */
  readonly language: string;
  /** @returns a day, such as `10 January 2027`. */
  day(names: IDayNames): string;
  /** @returns a day with its weekday, such as `Sunday 10 January 2027`. */
  weekdayAndDay(names: IDayNames): string;
  /** @returns a day of the year already named, such as `Monday 11 January`. */
  weekdayAndDayOfSameYear(names: IDayNames): string;
  /** @returns a day whose year is plain, such as `28 March`. */
  dayOfSameYear(names: IDayNames): string;
  /** @returns a time with its offset, such as `01:30 (UTC+1)`. */
  timeWithOffset(time: string, offset: string): string;
  /** @returns a time on another day, such as `21:30 on Saturday`. */
  timeOnDay(time: string, day: string): string;
  /** @returns one moment in the reader's zone. */
  moment(day: string, time: string): string;
  /** @returns the window in the reader's zone. */
  window(day: string, start: string, end: string): string;
  /** @returns the start in UTC; `weekday` is `null` when the day is the reader's. */
  startInUtc(time: string, weekday: string | null): string;
  /** @returns the start in UTC, when that is the page's zone. */
  startInUtcOfPage(time: string, weekday: string | null): string;
  /** @returns the start in the page's zone. */
  startInPageZone(time: string, city: string): string;
  /** @returns what to say about a date that cannot be read; without a quote when the text is empty. */
  unreadableDate(text: string): string;
  /** @returns what to say about a time that cannot be read; without a quote when the text is empty. */
  unreadableTime(text: string): string;
  /** @returns what to say about a length that cannot be read; without a quote when the text is empty. */
  unreadableLength(text: string): string;
  /** @returns the question for a date with two readings. */
  whichDay(text: string): string;
  /** What to say under a date with two readings. */
  readonly twoReadings: string;
  /** @returns that a time does not exist on a day, because the clocks go forward over it. */
  skippedTime(time: string, day: string): string;
  /** @returns between which times the clocks go forward, and where the start is now. */
  movedStart(from: string, to: string, start: string): string;
  /** @returns the question about a time that happens twice on a day, because the clocks go back over it. */
  repeatedTime(time: string, day: string): string;
  /** @returns the first of a time that happens twice. */
  firstOfTwo(time: string): string;
  /** @returns the second of a time that happens twice, some minutes after the first. */
  secondOfTwo(time: string, minutesLater: number): string;
  /** What to say when the end is before or at the start. */
  readonly endNotAfterStart: string;
  /** @returns what to say about a zone the runtime does not know. */
  unknownZone(zoneId: string): string;
}
