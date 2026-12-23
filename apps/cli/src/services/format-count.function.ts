/**
 * A count with its noun, singular for one.
 *
 * @param count - the count.
 * @param noun - the singular noun.
 * @returns such as `1 request` or `4 requests`.
 */
export function formatCount(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}
