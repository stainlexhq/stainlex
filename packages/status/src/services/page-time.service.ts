import { pageWords } from '../constants/page-words.constant.js';

const MS_PER_DAY = 86_400_000;

/**
 * Writes the page's days and times (F50 look §9): 24 hours, `10 Jan` in a list, `Sunday 10 January` in a sentence.
 *
 * @remarks
 * A moment is in milliseconds since 1970 and is written in the zone given; a day is `YYYY-MM-DD` in the page's zone. The
 * page is drawn once for every reader, so it shows the page's own time, and says so in its footer.
 */
export class PageTimeService {
  /** @returns the day a moment falls on. */
  toDay(moment: number, timeZone: string): string {
    const parts = this.readParts(moment, {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return `${parts.get('year') ?? ''}-${parts.get('month') ?? ''}-${parts.get('day') ?? ''}`;
  }

  /** @returns the day a number of days later, or earlier when it is negative. */
  addDays(day: string, count: number): string {
    return new Date(this.toUtc(day) + count * MS_PER_DAY).toISOString().slice(0, 10);
  }

  /** @returns how many days the second day is after the first. */
  countDays(from: string, to: string): number {
    return (this.toUtc(to) - this.toUtc(from)) / MS_PER_DAY;
  }

  /** @returns `10 Jan`. */
  formatShortDay(day: string): string {
    return this.formatDay(day, { day: 'numeric', month: 'short' }, ['day', 'month']);
  }

  /** @returns `10 January`. */
  formatLongDay(day: string): string {
    return this.formatDay(day, { day: 'numeric', month: 'long' }, ['day', 'month']);
  }

  /** @returns `Sunday 10 January`. */
  formatWeekday(day: string): string {
    return this.formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' }, [
      'weekday',
      'day',
      'month',
    ]);
  }

  /** @returns `10 January 2027`. */
  formatDayWithYear(day: string): string {
    return this.formatDay(day, { day: 'numeric', month: 'long', year: 'numeric' }, [
      'day',
      'month',
      'year',
    ]);
  }

  /** @returns `09:41`. */
  formatClock(moment: number, timeZone: string): string {
    const parts = this.readParts(moment, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    return `${parts.get('hour') ?? ''}:${parts.get('minute') ?? ''}`;
  }

  /** @returns the zone's short name at a moment, such as `EST`. */
  formatZone(moment: number, timeZone: string): string {
    return this.readParts(moment, { timeZone, timeZoneName: 'short' }).get('timeZoneName') ?? '';
  }

  /** @returns `09:41 EST`, or `28 Dec, 09:41 EST` when that is not the day given. */
  formatMoment(moment: number, timeZone: string, today: string): string {
    const day = this.toDay(moment, timeZone);
    const time = `${this.formatClock(moment, timeZone)} ${this.formatZone(moment, timeZone)}`;
    return day === today ? time : `${this.formatShortDay(day)}, ${time}`;
  }

  /** @returns `18:00`, or `Monday 11 January, 02:00` when that is not the day given. */
  formatEnd(moment: number, timeZone: string, startDay: string): string {
    const day = this.toDay(moment, timeZone);
    const clock = this.formatClock(moment, timeZone);
    return day === startDay ? clock : `${this.formatWeekday(day)}, ${clock}`;
  }

  /** @returns the parts of a formatted moment, by their type. */
  private readParts(
    moment: number,
    options: Intl.DateTimeFormatOptions,
  ): ReadonlyMap<string, string> {
    const format = new Intl.DateTimeFormat(pageWords.language, options);
    return new Map(format.formatToParts(moment).map(({ type, value }) => [type, value]));
  }

  /** @returns the parts of a day in the order given, whatever the language's own order is. */
  private formatDay(
    day: string,
    options: Intl.DateTimeFormatOptions,
    order: readonly Intl.DateTimeFormatPartTypes[],
  ): string {
    const parts = this.readParts(this.toUtc(day), { ...options, timeZone: 'UTC' });
    return order.map((type) => parts.get(type) ?? '').join(' ');
  }

  /** @returns the midnight that begins a day, read as if it were UTC. */
  private toUtc(day: string): number {
    return Date.parse(`${day}T00:00:00Z`);
  }
}
