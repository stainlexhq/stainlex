import type { IRepeatedTimeWords, ISkippedTimeWords } from '../interfaces/i-clock-change-words.js';
import type { IDateTimeWords } from '../interfaces/i-date-time-words.js';
import type { IWindowMoment } from '../interfaces/i-window-moment.js';
import { buildDayNames } from './calendar-names.function.js';
import { resolveDateTimeWords } from './resolve-date-time-words.function.js';
import { toLocalDayTime } from './to-local-day-time.function.js';

const MS_PER_MINUTE = 60_000;

/**
 * Says that the start was moved, because the clocks go forward over the time that was typed (F50, look guide §8.1).
 *
 * @param start - the start as it was read.
 * @param zoneId - the zone it was typed in.
 * @param language - the admin's language, a well-formed BCP 47 tag.
 * @returns the words; `null` for a time that exists.
 */
export function describeSkippedTime(
  start: IWindowMoment,
  zoneId: string,
  language: string,
): ISkippedTimeWords | null {
  const { movedForwardMinutes } = start;
  if (movedForwardMinutes === 0) return null;
  const words = resolveDateTimeWords(language);
  const movedTo = readWallClock(Date.parse(start.moment), zoneId);
  const jumpEnd = findJumpEnd(Date.parse(start.moment), movedForwardMinutes, zoneId);
  const jumpMs = movedForwardMinutes * MS_PER_MINUTE;
  const typed = new Date(movedTo - jumpMs);
  return {
    title: words.skippedTime(toClock(typed), nameDay(typed, words)),
    text: words.movedStart(
      toClock(new Date(jumpEnd - jumpMs)),
      toClock(new Date(jumpEnd)),
      toClock(new Date(movedTo)),
    ),
  };
}

/**
 * Asks which one is meant of a start that happens twice, because the clocks go back over it (F50, look guide §8.1).
 *
 * @param first - the start as it was read, the first of the two.
 * @param zoneId - the zone it was typed in.
 * @param language - the admin's language, a well-formed BCP 47 tag.
 * @returns the question; `null` for a time that happens once.
 */
export function describeRepeatedTime(
  first: IWindowMoment,
  zoneId: string,
  language: string,
): IRepeatedTimeWords | null {
  if (first.secondMoment === null) return null;
  const words = resolveDateTimeWords(language);
  const typed = new Date(readWallClock(Date.parse(first.moment), zoneId));
  const minutesLater = (Date.parse(first.secondMoment) - Date.parse(first.moment)) / MS_PER_MINUTE;
  return {
    question: words.repeatedTime(toClock(typed), nameDay(typed, words)),
    first: words.firstOfTwo(toClock(typed)),
    second: words.secondOfTwo(toClock(typed), minutesLater),
  };
}

/** @returns what the clock on the wall shows at a moment, read as if it were UTC. */
function readWallClock(atMs: number, zoneId: string): number {
  const { day, time } = toLocalDayTime(new Date(atMs), zoneId);
  return Date.parse(`${day}T${time}Z`);
}

/** @returns the time the clocks jump to, as the wall shows it. It is at most the jump's own length before the moment. */
function findJumpEnd(atMs: number, jumpMinutes: number, zoneId: string): number {
  const wallClock = readWallClock(atMs, zoneId);
  const minutes = Array.from({ length: jumpMinutes }, (_, index) => index);
  const minutesSince = minutes.find((minute) => {
    const earlier = (minute + 1) * MS_PER_MINUTE;
    return readWallClock(atMs - earlier, zoneId) !== wallClock - earlier;
  });
  return wallClock - (minutesSince ?? 0) * MS_PER_MINUTE;
}

/** @returns the time of a wall clock, `HH:mm`. */
function toClock(wallClock: Date): string {
  return wallClock.toISOString().slice(11, 16);
}

/** @returns the day of a wall clock, without its year. */
function nameDay(wallClock: Date, words: IDateTimeWords): string {
  return words.dayOfSameYear(buildDayNames(wallClock.toISOString().slice(0, 10), words.language));
}
