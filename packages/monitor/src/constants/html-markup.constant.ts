/** The characters HTML text and attribute values must not hold raw, with their entities. */
export const htmlEntities: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;'],
]);

/** The pattern of every character {@link htmlEntities} replaces. */
export const htmlSpecialCharacters = /[&<>"']/g;
