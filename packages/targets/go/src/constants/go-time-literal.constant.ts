/** The Go type of a `date-time` or `date` value (`goFormats`). */
export const goTimeType = 'time.Time';

/** A `date` text, which is midnight in UTC. */
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** A `date-time` text: its day, hour and minute, then its second, fraction and offset. */
const dateTimePattern =
  /^(\d{4}-\d{2}-\d{2}[Tt\s]\d{2}:\d{2}):(\d{2})(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})?$/;

/** The months as Go's `time` package names them. */
const goMonths: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** How many digits a second's fraction has in Go, which counts nanoseconds. */
const nanosecondDigits = 9;

/**
 * Writes a date as a Go `time.Time`: `time.Date(2024, time.January, 1, 0, 0, 0, 0, time.UTC)`.
 *
 * @remarks
 * UNCONFIRMED: no page of the reference says how a pinned Go SDK's test writes a date. This form is one
 * expression that cannot fail, and the same on every run, which `time.Now()` is not (P3). A text with an
 * offset is written as the same instant in UTC, and one with none is read as UTC.
 *
 * @param text - a `date` or `date-time` value.
 * @returns the expression, or `null` for a text that is no date.
 */
export const toGoTimeLiteral = (text: string): string | null => {
  const match = dateTimePattern.exec(datePattern.test(text) ? `${text}T00:00:00Z` : text);
  if (match === null) {
    return null;
  }
  const [, minute = '', second, fraction = '', offset = 'Z'] = match;
  // The second is written as it is given: a leap second, which `Date` does not read, is one Go takes.
  const instant = new Date(`${minute}:00${offset}`.toUpperCase());
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const parts = [
    instant.getUTCFullYear(),
    `time.${goMonths[instant.getUTCMonth()] ?? ''}`,
    instant.getUTCDate(),
    instant.getUTCHours(),
    instant.getUTCMinutes(),
    Number(second),
    Number(fraction.slice(0, nanosecondDigits).padEnd(nanosecondDigits, '0')),
    'time.UTC',
  ];
  return `time.Date(${parts.join(', ')})`;
};
