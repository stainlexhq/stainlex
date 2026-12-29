import { resolveNameLocales, toComparableName } from './calendar-names.function.js';

/** A whole number above zero and a unit. */
const LENGTH_TEXT = /^([1-9]\d{0,3}) ?([^\d\s]+)$/;

/** The units a length is typed in, and the minutes in each. A day is 24 hours, also when the clocks change. */
const minutesByUnit: ReadonlyMap<string, number> = new Map([
  ['minute', 1],
  ['hour', 60],
  ['day', 1440],
]);

const unitDisplays = ['long', 'short', 'narrow'] as const;

/**
 * Reads how long a window is, such as `1 hour`, `30 min` or `1h` (F50, look guide §8.1).
 *
 * @remarks
 * A number without a unit is refused, because nobody can say whether `2` is two minutes or two hours.
 *
 * @param text - what was typed or chosen. Case and extra spaces do not matter.
 * @param language - the admin's language. The units are read in it and in English.
 * @returns the length in minutes, or `null` when it is not one.
 */
export function readTypedLength(text: string, language: string): number | null {
  const match = LENGTH_TEXT.exec(text.trim().replace(/\s+/g, ' '));
  if (!match) return null;
  const name = toComparableName(match[2] ?? '');
  for (const [unit, minutes] of minutesByUnit) {
    if (listUnitNames(unit, language).includes(name)) return Number(match[1]) * minutes;
  }
  return null;
}

/** Lists the names of a unit for one and for several, in full and short. */
function listUnitNames(unit: string, language: string): readonly string[] {
  const formats = resolveNameLocales(language).flatMap((locale) =>
    unitDisplays.map(
      (unitDisplay) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay }),
    ),
  );
  return formats.flatMap((format) => [pickUnitName(format, 1), pickUnitName(format, 2)]);
}

/** Takes the unit out of a formatted count, ready to compare. */
function pickUnitName(format: Intl.NumberFormat, count: number): string {
  return toComparableName(
    format.formatToParts(count).find((part) => part.type === 'unit')?.value ?? '',
  );
}
