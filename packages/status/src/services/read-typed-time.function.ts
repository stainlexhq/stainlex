/** `22:00`, `22.00`, `2200` or `9:30`. */
const DAY_CLOCK_TEXT = /^(\d{1,2}[:.]|\d{2})(\d{2})$/;
/** `10 pm`, `10:30pm`. */
const HALF_DAY_CLOCK_TEXT = /^(\d{1,2})(?:[:.](\d{2}))? ?([ap])m$/;

/**
 * Reads a time the way people write it (F50, look guide §8.1).
 *
 * @remarks
 * `22` alone, `24:00`, `noon` and `midnight` are refused, as the guide says.
 *
 * @param text - what was typed. Case and extra spaces do not matter.
 * @returns the time as `HH:mm`, or `null` when it is not one.
 */
export function readTypedTime(text: string): string | null {
  const plain = text.toLowerCase().trim().replace(/\s+/g, ' ');
  const dayClock = DAY_CLOCK_TEXT.exec(plain);
  if (dayClock) return toTime(Number.parseInt(dayClock[1] ?? '', 10), Number(dayClock[2]));
  const halfDayClock = HALF_DAY_CLOCK_TEXT.exec(plain);
  if (!halfDayClock) return null;
  const hour = Number(halfDayClock[1]);
  if (hour < 1 || hour > 12) return null;
  const hourOfDay = (hour % 12) + (halfDayClock[3] === 'p' ? 12 : 0);
  return toTime(hourOfDay, Number(halfDayClock[2] ?? 0));
}

/** @returns the time as `HH:mm`, or `null` when a day has no such hour or minute. */
function toTime(hour: number, minute: number): string | null {
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
