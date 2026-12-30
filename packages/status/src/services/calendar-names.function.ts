import type { IDayNames } from '../interfaces/i-day-names.js';

/** Both spellings of English: September is shortened to `Sept` in the first and to `Sep` in the second. */
const englishLocales = ['en-GB', 'en-US'];

/** Any year will do to name its months. */
const yearOfMonthNames = 2024;

/** The calendar and the digits we write, whatever a language prefers. */
const calendarOptions = { calendar: 'gregory', numberingSystem: 'latn', timeZone: 'UTC' } as const;

/**
 * The ways a runtime names a month: in full and short, alone and beside a day, because the name changes there in some
 * languages (`Jun` and `10. Juni` in German).
 */
const monthOptions: readonly Intl.DateTimeFormatOptions[] = [
  { month: 'long' },
  { month: 'short' },
  { month: 'long', day: 'numeric' },
  { month: 'short', day: 'numeric' },
];

const weekdayOptions: readonly Intl.DateTimeFormatOptions[] = [
  { weekday: 'long' },
  { weekday: 'short' },
];

/**
 * Lists the locales whose names a person may type: English and their own language.
 *
 * @param language - a well-formed BCP 47 tag.
 * @returns the locales. A language the runtime does not know is left out: `Intl` would use the machine's instead.
 */
export function resolveNameLocales(language: string): readonly string[] {
  return [...englishLocales, ...Intl.DateTimeFormat.supportedLocalesOf(language)];
}

/**
 * Writes a name the way names are compared: lower case, one form of each letter, no dot at the end.
 *
 * @param name - a name from `Intl`, or a word a person typed.
 * @returns the name to compare.
 */
export function toComparableName(name: string): string {
  return name.normalize('NFC').toLowerCase().replace(/\.$/, '');
}

/**
 * Finds the month a word names.
 *
 * @param word - one word a person typed.
 * @param language - the admin's language.
 * @returns the month, 1 to 12, or `null` when the word names none, or names two in the two languages.
 */
export function findMonth(word: string, language: string): number | null {
  const name = toComparableName(word);
  const formats = createFormats(monthOptions, language);
  const months = Array.from({ length: 12 }, (_, index) => index + 1).filter((month) =>
    formats.some(
      (format) => pickName(format, Date.UTC(yearOfMonthNames, month - 1, 1), 'month') === name,
    ),
  );
  return months.length === 1 ? (months[0] ?? null) : null;
}

/**
 * Checks a typed weekday against a day.
 *
 * @param word - one word a person typed.
 * @param day - the day, as `YYYY-MM-DD`.
 * @param language - the admin's language.
 * @returns whether the word names the weekday of that day.
 */
export function isWeekdayOf(word: string, day: string, language: string): boolean {
  const name = toComparableName(word);
  return createFormats(weekdayOptions, language).some(
    (format) => pickName(format, Date.parse(day), 'weekday') === name,
  );
}

/**
 * Names a day in one language.
 *
 * @param day - the day, as `YYYY-MM-DD`.
 * @param language - the language of the words the names stand beside.
 * @returns the names, for the words to put in their order.
 */
export function buildDayNames(day: string, language: string): IDayNames {
  const parts = new Intl.DateTimeFormat(language, {
    ...calendarOptions,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).formatToParts(Date.parse(day));
  const field = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    weekday: field('weekday'),
    dayOfMonth: field('day'),
    month: field('month'),
    year: day.slice(0, 4),
  };
}

/** Builds one format for each locale and option, once for all the names a word is compared with. */
function createFormats(
  options: readonly Intl.DateTimeFormatOptions[],
  language: string,
): readonly Intl.DateTimeFormat[] {
  return resolveNameLocales(language).flatMap((locale) =>
    options.map((option) => new Intl.DateTimeFormat(locale, { ...calendarOptions, ...option })),
  );
}

/** Takes one name out of a formatted day, ready to compare. */
function pickName(
  format: Intl.DateTimeFormat,
  atMs: number,
  type: Intl.DateTimeFormatPartTypes,
): string {
  return toComparableName(
    format.formatToParts(atMs).find((part) => part.type === type)?.value ?? '',
  );
}
