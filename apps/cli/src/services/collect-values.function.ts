/**
 * Collects the values of an option that may be given more than once, as commander's parser of the option.
 *
 * @param value - the value just read.
 * @param values - those before it.
 * @returns all of them, in order.
 */
export function collectValues(value: string, values: readonly string[]): string[] {
  return [...values, value];
}
