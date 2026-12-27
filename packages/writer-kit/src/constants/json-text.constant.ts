import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { TestValue } from '../interfaces/i-test-value.js';

/** One level of a JSON body's indentation in a curl snippet. */
const jsonIndent = '  ';

/**
 * Writes a test value as JSON text, pretty-printed two spaces a level, its object entries in the
 * order they are held (the shared field order) and never reordered, as `JSON.stringify` would move
 * integer-like keys ahead of the others (P3).
 *
 * @param value - the value, already pruned.
 * @param depth - the indentation level the value starts at.
 * @returns the JSON text, or `null` for a value with no JSON form: a file or an omitted value, at
 *   any depth.
 */
export function renderJsonText(value: TestValue, depth = 0): string | null {
  switch (value.kind) {
    case TestValueKind.scalar:
      return JSON.stringify(value.value);
    case TestValueKind.ambiguous:
      return renderJsonText(value.value, depth);
    case TestValueKind.list: {
      const items = value.items.map((item) => renderJsonText(item, depth + 1));
      return joinJsonParts(items, '[]', depth);
    }
    case TestValueKind.object: {
      const entries = value.entries.map(({ wireName, value: entryValue }) => {
        const text = renderJsonText(entryValue, depth + 1);
        return text === null ? null : `${JSON.stringify(wireName)}: ${text}`;
      });
      return joinJsonParts(entries, '{}', depth);
    }
    case TestValueKind.file:
    case TestValueKind.omitted:
      return null;
  }
}

/**
 * Joins the parts of a JSON list or object, one a line.
 *
 * @param parts - the parts' texts, in order.
 * @param brackets - the opening and closing bracket, `[]` or `{}`.
 * @param depth - the indentation level the list or object starts at.
 * @returns the text, `[]` or `{}` when there is no part, or `null` when a part has no JSON form.
 */
function joinJsonParts(
  parts: ReadonlyArray<string | null>,
  brackets: string,
  depth: number,
): string | null {
  if (!parts.every((part): part is string => part !== null)) {
    return null;
  }
  if (parts.length === 0) {
    return brackets;
  }
  const inner = jsonIndent.repeat(depth + 1);
  const lines = parts.map((part) => `${inner}${part}`).join(',\n');
  return [brackets.charAt(0), lines, `${jsonIndent.repeat(depth)}${brackets.charAt(1)}`].join('\n');
}
