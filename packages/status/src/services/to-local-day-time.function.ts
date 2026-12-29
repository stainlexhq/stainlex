import type { ILocalDayTime } from '../interfaces/i-local-day-time.js';

/**
 * Says what a clock on the wall of a zone shows at a moment (F50, design part 2 §8.1).
 *
 * @param moment - the moment.
 * @param zoneId - an IANA zone the runtime knows; another one throws a `RangeError`.
 * @returns the day and the time there. `Intl` does the arithmetic; the locale is fixed, so the machine's has no say.
 */
export function toLocalDayTime(moment: Date, zoneId: string): ILocalDayTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zoneId,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(moment);
  const field = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    day: `${field('year').padStart(4, '0')}-${field('month')}-${field('day')}`,
    time: `${field('hour')}:${field('minute')}`,
  };
}
