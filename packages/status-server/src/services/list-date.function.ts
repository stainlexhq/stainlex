/** A date as ISO 8601 writes it, or as databases do: with a time, and with a zone, or without either. */
const datePattern =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?) ?(Z|UTC|[+-]\d{2}:?\d{2})?)?$/i;

/** @returns whether a day is in the calendar: the 31st of February would else be one in March. */
function isRealDay(day: string): boolean {
  const midnight = Date.parse(`${day}T00:00Z`);
  return !Number.isNaN(midnight) && new Date(midnight).toISOString().startsWith(day);
}

/** @returns a zone as ISO 8601 writes it. */
function toZone(typed: string): string {
  return /^(?:Z|UTC)$/i.test(typed) ? 'Z' : typed.replace(/^(...)(\d\d)$/, '$1:$2');
}

/**
 * Reads a date of a list. `05/01/2024` is another day in London than in New York, so only what is the same everywhere counts.
 *
 * @param text - the date. Without a zone it is UTC.
 * @returns it in milliseconds since 1970; `null` when it cannot be read for sure.
 */
export function readListDate(text: string): number | null {
  const [, day, time = '00:00', zone = 'Z'] = datePattern.exec(text) ?? [];
  if (day === undefined || !isRealDay(day)) return null;
  const atMs = Date.parse(`${day}T${time}${toZone(zone)}`);
  return Number.isNaN(atMs) ? null : atMs;
}
