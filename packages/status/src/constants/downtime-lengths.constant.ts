/** How long downtime can be, by what the list says and sends (F50, look guide §8.1), in minutes. */
export const downtimeLengths: ReadonlyMap<string, number> = new Map([
  ['15 minutes', 15],
  ['30 minutes', 30],
  ['1 hour', 60],
  ['2 hours', 120],
  ['3 hours', 180],
  ['4 hours', 240],
  ['8 hours', 480],
  ['1 day', 1440],
]);

/** How long it is unless a person says otherwise. */
export const usualLength = '1 hour';
