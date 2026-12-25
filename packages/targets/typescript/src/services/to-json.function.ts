/**
 * Serialises a JSON file the way npm does: two-space indent and a final newline.
 *
 * @param value - the file's content.
 * @returns the file's text.
 */
export function toJson(value: object): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
