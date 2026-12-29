/**
 * Names the place of a time zone, to say whose days a screen shows.
 *
 * @param timeZone - the IANA time zone, such as `Europe/London`.
 * @returns the place, such as `London`.
 */
export function toZonePlace(timeZone: string): string {
  return timeZone.replace(/^.*\//, '').replaceAll('_', ' ');
}

/**
 * Writes a day the way every screen does (F50, look guide §8.1): `10 Jan 2027`.
 *
 * @param atMs - a moment of the day, in milliseconds since 1970.
 * @param timeZone - the IANA time zone whose day it is: the page's.
 * @returns the day.
 */
export function formatDay(atMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).formatToParts(atMs);
  const field = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${field('day')} ${field('month')} ${field('year')}`;
}
