const minuteMs = 60_000;
const minutesInHour = 60;
const minutesInDay = 24 * minutesInHour;

/**
 * Writes a length in its two largest units. The script of the admin keeps the lengths on a screen right with it.
 *
 * @param lengthMs - the length, in milliseconds.
 * @returns `53 minutes`, `2 hours 5 minutes` or `3 days 1 hour`; one minute at least.
 */
export function formatLength(lengthMs: number): string {
  const minutes = Math.max(1, Math.round(lengthMs / minuteMs));
  const [days, hours] = [Math.floor(minutes / minutesInDay), Math.floor(minutes / minutesInHour)];
  if (days > 0) {
    return joinUnits(count(days, 'day'), hours % 24, 'hour');
  }
  return hours > 0
    ? joinUnits(count(hours, 'hour'), minutes % minutesInHour, 'minute')
    : count(minutes, 'minute');
}

/** @returns the larger unit, and the smaller one behind it unless it is zero. */
function joinUnits(larger: string, smaller: number, noun: string): string {
  return smaller === 0 ? larger : `${larger} ${count(smaller, noun)}`;
}

/** @returns a count with its noun, such as `2 hours`. */
function count(number: number, noun: string): string {
  return `${number} ${noun}${number === 1 ? '' : 's'}`;
}
