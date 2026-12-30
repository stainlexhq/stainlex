/** @returns a number as people read it, such as `12,000`. */
export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}
