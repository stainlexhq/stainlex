import type { IClock } from '@stainlex/writer-kit';
import { LocalTimeProblem } from '../enums/local-time-problem.enum.js';
import type { ILocalTimeReading } from '../interfaces/i-local-time-reading.js';
import type { ILocalWindowReading } from '../interfaces/i-local-window-reading.js';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
/** Year, month, day, hour, minute, optional seconds, optional `Z` or `+HH:mm` offset. */
const TIME_TEXT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * Turns a typed time, a local time with an IANA zone or a text with an offset, into the right moment (F50, design
 * part 2 §8.1, point 4).
 *
 * @remarks
 * The only place that does arithmetic on local times. It uses `Intl` and `Date` and no library, and no Node built-in,
 * because it runs on Workers. A time that does not exist moves forward by the jump; a time that happens twice takes
 * the first and offers the second; an offset in the text decides. Anything it cannot read gives a problem and never a
 * moment. The zone data is the runtime's, so tests use past dates only.
 */
export class LocalTimeService {
  /** @param clock - the only source of now, for `isPast`. */
  constructor(private readonly clock: IClock) {}

  /**
   * Reads one typed time.
   *
   * @param text - `YYYY-MM-DDTHH:mm`, with optional `:ss` and an optional `Z` or `+HH:mm` offset.
   * @param zoneId - the IANA zone the time is typed in, and the zone whose offset is reported.
   * @returns the moment, or the problem; never a moment that was guessed.
   */
  readTime(text: string, zoneId: string): ILocalTimeReading {
    if (!this.isKnownZone(zoneId)) return this.failure(LocalTimeProblem.invalidZone);
    const match = TIME_TEXT.exec(text);
    const wallClock = match ? this.toWallClockMs(match) : null;
    if (match === null || wallClock === null) return this.failure(LocalTimeProblem.invalidText);
    const offsetText = match[7];
    if (offsetText === undefined) return this.readWithoutOffset(wallClock, zoneId);
    const offsetMinutes = this.parseOffsetMinutes(offsetText);
    if (offsetMinutes === null) return this.failure(LocalTimeProblem.invalidText);
    return this.success(wallClock - offsetMinutes * MS_PER_MINUTE, zoneId, 0, null);
  }

  /**
   * Reads a typed start and end in one zone, so a window across a clock change has the right length.
   *
   * @param startText - the start, as for `readTime`.
   * @param endText - the end, as for `readTime`.
   * @param zoneId - the IANA zone both are typed in.
   * @returns both readings and the first problem; an end at or before the start is `endBeforeStart`.
   */
  readWindow(startText: string, endText: string, zoneId: string): ILocalWindowReading {
    const start = this.readTime(startText, zoneId);
    const end = this.readTime(endText, zoneId);
    const problem = start.problem ?? end.problem ?? this.orderProblem(start, end);
    return { problem, start, end };
  }

  /** @returns `endBeforeStart` when both readings have a moment and the end is not after the start. */
  private orderProblem(start: ILocalTimeReading, end: ILocalTimeReading): LocalTimeProblem | null {
    if (start.moment === null || end.moment === null) return null;
    return Date.parse(end.moment) <= Date.parse(start.moment)
      ? LocalTimeProblem.endBeforeStart
      : null;
  }

  /** Resolves a time typed without an offset: gap moves forward, a repeat takes the first. */
  private readWithoutOffset(wallClock: number, zoneId: string): ILocalTimeReading {
    const offsetBefore = this.offsetMinutesAt(wallClock - MS_PER_DAY, zoneId);
    const offsetAfter = this.offsetMinutesAt(wallClock + MS_PER_DAY, zoneId);
    const candidates = [...new Set([offsetBefore, offsetAfter])]
      .map((offset) => wallClock - offset * MS_PER_MINUTE)
      .filter(
        (instant) =>
          this.offsetMinutesAt(instant, zoneId) === (wallClock - instant) / MS_PER_MINUTE,
      )
      .sort((a, b) => a - b);
    if (candidates.length === 0) {
      return this.success(
        wallClock - offsetBefore * MS_PER_MINUTE,
        zoneId,
        offsetAfter - offsetBefore,
        null,
      );
    }
    const [first = wallClock, second = null] = candidates;
    return this.success(first, zoneId, 0, second);
  }

  /** Builds a reading for a decided moment. */
  private success(
    instant: number,
    zoneId: string,
    movedForwardMinutes: number,
    second: number | null,
  ): ILocalTimeReading {
    return {
      problem: null,
      moment: new Date(instant).toISOString(),
      offsetMinutes: this.offsetMinutesAt(instant, zoneId),
      movedForwardMinutes,
      secondMoment: second === null ? null : new Date(second).toISOString(),
      isPast: instant < this.clock.now().getTime(),
    };
  }

  /** Builds a reading that carries only a problem. */
  private failure(problem: LocalTimeProblem): ILocalTimeReading {
    return {
      problem,
      moment: null,
      offsetMinutes: null,
      movedForwardMinutes: 0,
      secondMoment: null,
      isPast: false,
    };
  }

  /** @returns the typed fields read as if they were UTC, or `null` when a field is out of range (such as 30 February). */
  private toWallClockMs(match: RegExpExecArray): number | null {
    const [year, month, day, hour, minute, second] = [1, 2, 3, 4, 5, 6].map((index) =>
      Number(match[index] ?? 0),
    );
    const wallClock = Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    );
    const read = new Date(wallClock);
    const readFields = [
      read.getUTCFullYear(),
      read.getUTCMonth() + 1,
      read.getUTCDate(),
      read.getUTCHours(),
      read.getUTCMinutes(),
      read.getUTCSeconds(),
    ];
    return readFields.every(
      (value, index) => value === [year, month, day, hour, minute, second][index],
    )
      ? wallClock
      : null;
  }

  /** @returns the offset of `Z` or `+HH:mm` in minutes, or `null` when the hour is above 23 or the minute above 59. */
  private parseOffsetMinutes(offsetText: string): number | null {
    if (offsetText === 'Z') return 0;
    const hours = Number(offsetText.slice(1, 3));
    const minutes = Number(offsetText.slice(4, 6));
    if (hours > 23 || minutes > 59) return null;
    return (offsetText.startsWith('-') ? -1 : 1) * (hours * 60 + minutes);
  }

  /** @returns whether the runtime knows the zone name. */
  private isKnownZone(zoneId: string): boolean {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zoneId });
      return zoneId !== '';
    } catch {
      return false;
    }
  }

  /** @returns the zone's offset from UTC at an instant, in minutes, east positive. */
  private offsetMinutesAt(instant: number, zoneId: string): number {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zoneId,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    }).formatToParts(new Date(instant));
    const field = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
    const shown = Date.UTC(
      field('year'),
      field('month') - 1,
      field('day'),
      field('hour'),
      field('minute'),
      field('second'),
    );
    return (shown - Math.floor(instant / 1000) * 1000) / MS_PER_MINUTE;
  }
}
