/** Writes a moment, in milliseconds since 1970, as text. */
export type TimeWriter = (moment: number) => string;

/**
 * Makes the writer of the times in the `/api/v2` files: ISO 8601 with milliseconds and the offset of the page's zone, such
 * as `2026-12-23T00:26:25.544-08:00` (F50, raw 15 §9.2).
 *
 * @remarks
 * Making an `Intl` format is slow and using it is not, so one writer serves all the times of a page. The format's language
 * is fixed, because the text is for programs, whatever the page's own language is. How Statuspage writes the offset of UTC
 * is UNCONFIRMED; here it is `+00:00`, like any other.
 *
 * @param timeZone - the page's IANA time zone.
 * @returns the writer.
 */
export function createOffsetTimeWriter(timeZone: string): TimeWriter {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
    timeZoneName: 'longOffset',
  });
  return (moment) => {
    const parts = new Map(format.formatToParts(moment).map(({ type, value }) => [type, value]));
    const read = (type: Intl.DateTimeFormatPartTypes): string => parts.get(type) ?? '';
    const day = `${read('year')}-${read('month')}-${read('day')}`;
    const time = `${read('hour')}:${read('minute')}:${read('second')}.${read('fractionalSecond')}`;
    // `GMT-08:00`. The standard also allows `GMT` alone for UTC.
    const offset = read('timeZoneName').slice('GMT'.length);
    return `${day}T${time}${offset === '' ? '+00:00' : offset}`;
  };
}
