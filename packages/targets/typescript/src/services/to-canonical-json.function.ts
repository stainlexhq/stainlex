/**
 * Serialises a value as canonical JSON: no whitespace, and an object's keys in code-point order at every depth,
 * so the same configuration is always the same text.
 *
 * @param value - a JSON value.
 * @returns its canonical text.
 */
export function toCanonicalJson(value: object): string {
  return JSON.stringify(value, (_key, nested: unknown) =>
    typeof nested === 'object' && nested !== null && !Array.isArray(nested)
      ? Object.fromEntries(
          Object.entries(nested).sort(([left], [right]) => (left < right ? -1 : 1)),
        )
      : nested,
  );
}
