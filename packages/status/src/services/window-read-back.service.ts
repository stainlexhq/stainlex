import type { IDateTimeWords } from '../interfaces/i-date-time-words.js';
import type { ILocalDayTime } from '../interfaces/i-local-day-time.js';
import type { IReadMoment } from '../interfaces/i-read-moment.js';
import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { IWindowMoment } from '../interfaces/i-window-moment.js';
import { buildDayNames } from './calendar-names.function.js';
import { resolveDateTimeWords } from './resolve-date-time-words.function.js';
import { toLocalDayTime } from './to-local-day-time.function.js';

/**
 * Writes back what was understood of a typed window (F50, look guide §8.1).
 *
 * @remarks
 * The browser shows this text while the person types and sends it along; the server writes it again and compares. So it
 * depends on nothing but its arguments.
 */
export class WindowReadBackService {
  /**
   * Builds the text, such as `Sunday 10 January 2027, 22:00 to 23:00. 22:00 UTC. 17:00 in New York, the page's time.`
   *
   * @remarks
   * Another day is named where it differs. Both offsets are shown when the clocks change inside the window, and when
   * the start was moved forward because it does not exist.
   *
   * @param window - the window, with the zone it was typed in.
   * @param pageZoneId - the zone of the page, a valid IANA name. It is left out when the window was typed in it.
   * @param language - the admin's language, a well-formed BCP 47 tag.
   * @returns the text; in English while the language has no words of its own.
   */
  buildReadBack(window: IReadWindow, pageZoneId: string, language: string): string {
    const words = resolveDateTimeWords(language);
    const start = toLocalDayTime(new Date(window.start.moment), window.zoneId);
    return [
      this.buildWindow(window, start, words),
      ...this.buildOtherZones(window.start, window.zoneId, pageZoneId, words),
    ].join(' ');
  }

  /**
   * Builds the text for one moment, such as `Tuesday 29 December 2026, 14:12. 14:12 UTC.`
   *
   * @param reading - the moment, with the zone it was typed in.
   * @param pageZoneId - the zone of the page, a valid IANA name.
   * @param language - the admin's language, a well-formed BCP 47 tag.
   * @returns the text, with the offset when the time was moved forward because it does not exist.
   */
  buildMomentReadBack({ at, zoneId }: IReadMoment, pageZoneId: string, language: string): string {
    const words = resolveDateTimeWords(language);
    const { day, time } = toLocalDayTime(new Date(at.moment), zoneId);
    const timeText =
      at.movedForwardMinutes > 0
        ? words.timeWithOffset(time, this.toOffsetText(at.offsetMinutes))
        : time;
    return [
      words.moment(words.weekdayAndDay(buildDayNames(day, words.language)), timeText),
      ...this.buildOtherZones(at, zoneId, pageZoneId, words),
    ].join(' ');
  }

  /**
   * Builds the text for a start whose own zone is said already, such as `22:00 UTC. 17:00 in New York, the page's time.`
   *
   * @param start - the start.
   * @param zoneId - the zone of the person.
   * @param pageZoneId - the zone of the page, a valid IANA name. It is left out when it is the person's.
   * @param language - the admin's language, a well-formed BCP 47 tag.
   * @returns the text.
   */
  buildOtherZonesText(
    start: IWindowMoment,
    zoneId: string,
    pageZoneId: string,
    language: string,
  ): string {
    return this.buildOtherZones(start, zoneId, pageZoneId, resolveDateTimeWords(language)).join(
      ' ',
    );
  }

  /** Builds the first sentence: the window in the zone it was typed in. */
  private buildWindow(window: IReadWindow, start: ILocalDayTime, words: IDateTimeWords): string {
    const end = toLocalDayTime(new Date(window.end.moment), window.zoneId);
    const hasOffsets =
      window.start.offsetMinutes !== window.end.offsetMinutes ||
      window.start.movedForwardMinutes > 0;
    const toTime = (time: string, offsetMinutes: number): string =>
      hasOffsets ? words.timeWithOffset(time, this.toOffsetText(offsetMinutes)) : time;
    const endTime = toTime(end.time, window.end.offsetMinutes);
    return words.window(
      words.weekdayAndDay(buildDayNames(start.day, words.language)),
      toTime(start.time, window.start.offsetMinutes),
      end.day === start.day
        ? endTime
        : words.timeOnDay(endTime, this.buildEndDay(end.day, start.day, words)),
    );
  }

  /** Builds the sentences on the start in UTC and in the page's zone, which can be one and the same. */
  private buildOtherZones(
    { moment }: IWindowMoment,
    typedZoneId: string,
    pageZoneId: string,
    words: IDateTimeWords,
  ): readonly string[] {
    const startAt = new Date(moment);
    const start = toLocalDayTime(startAt, typedZoneId);
    const utc = toLocalDayTime(startAt, 'UTC');
    const utcWeekday = this.findOtherWeekday(utc.day, start.day, words);
    const pageZone = this.toCanonicalZone(pageZoneId);
    const isTypedInPageZone = pageZone === this.toCanonicalZone(typedZoneId);
    if (isTypedInPageZone) return [words.startInUtc(utc.time, utcWeekday)];
    if (pageZone === 'UTC') return [words.startInUtcOfPage(utc.time, utcWeekday)];
    const page = toLocalDayTime(startAt, pageZoneId);
    const pageWeekday = this.findOtherWeekday(page.day, start.day, words);
    const pageTime = pageWeekday === null ? page.time : words.timeOnDay(page.time, pageWeekday);
    return [
      words.startInUtc(utc.time, utcWeekday),
      words.startInPageZone(pageTime, this.toCity(pageZoneId)),
    ];
  }

  /** Names the day of the end, with its year only when that is another one. */
  private buildEndDay(endDay: string, startDay: string, words: IDateTimeWords): string {
    const names = buildDayNames(endDay, words.language);
    const isSameYear = endDay.slice(0, 4) === startDay.slice(0, 4);
    return isSameYear ? words.weekdayAndDayOfSameYear(names) : words.weekdayAndDay(names);
  }

  /** @returns the weekday of a day in another zone, or `null` when it is the day of the start. */
  private findOtherWeekday(day: string, startDay: string, words: IDateTimeWords): string | null {
    return day === startDay ? null : buildDayNames(day, words.language).weekday;
  }

  /** @returns one name for a zone that has several, such as `Asia/Calcutta` and `Asia/Kolkata`. */
  private toCanonicalZone(zoneId: string): string {
    return new Intl.DateTimeFormat('en-US', { timeZone: zoneId }).resolvedOptions().timeZone;
  }

  /** @returns the city in a zone's name: `New York` for `America/New_York`. */
  private toCity(zoneId: string): string {
    return zoneId.slice(zoneId.lastIndexOf('/') + 1).replaceAll('_', ' ');
  }

  /** @returns an offset as `UTC+1`, `UTC-4` or `UTC+10:30`. */
  private toOffsetText(offsetMinutes: number): string {
    const minutes = Math.abs(offsetMinutes);
    const rest = minutes % 60 === 0 ? '' : `:${String(minutes % 60).padStart(2, '0')}`;
    return `UTC${offsetMinutes < 0 ? '-' : '+'}${String(Math.floor(minutes / 60))}${rest}`;
  }
}
