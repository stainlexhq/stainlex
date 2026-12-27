import { TestValueKind } from '../enums/test-value-kind.enum.js';
import type { ITestObjectValue } from '../interfaces/i-test-object-value.js';
import type { TestValue } from '../interfaces/i-test-value.js';

/** One level of a hashtable's indentation. */
const indentUnit = '    ';

/** Every character PowerShell reads as a single quote: the ASCII one and the typographic four. */
const singleQuotePattern = /['\u2018\u2019\u201A\u201B]/gu;

/**
 * Quotes text for PowerShell in single quotes, so nothing in it expands or runs: `$`, a backtick, `;`
 * and a line break are themselves there, and a quote is doubled.
 *
 * @remarks
 * PowerShell ends a single-quoted string at a typographic quote too (`\u2018\u2019\u201A\u201B`), so
 * each of those is doubled as `'` is (about_Quoting_Rules; the parser's `IsSingleQuote`).
 *
 * @param text - the text.
 * @returns the quoted text, such as `'it''s'`.
 */
export function quoteForPowerShell(text: string): string {
  return `'${text.replace(singleQuotePattern, '$&$&')}'`;
}

/**
 * Writes a hashtable, one entry a line.
 *
 * @param opening - what it opens with: `@{`, or `[ordered]@{` to keep the entries' order.
 * @param entries - each entry's name and its value as a PowerShell expression.
 * @param depth - the indentation level it starts at.
 * @returns the hashtable; an empty one on one line.
 */
export function renderHashtable(
  opening: string,
  entries: ReadonlyArray<readonly [string, string]>,
  depth = 0,
): string {
  if (entries.length === 0) {
    return `${opening}}`;
  }
  const lines = entries.map(
    ([name, value]) => `${indentUnit.repeat(depth + 1)}${quoteForPowerShell(name)} = ${value}`,
  );
  return [opening, ...lines, `${indentUnit.repeat(depth)}}`].join('\n');
}

/**
 * Writes a JSON value as the PowerShell expression `ConvertTo-Json` turns back into it.
 *
 * @param value - the value, already pruned.
 * @param depth - the indentation level it starts at.
 * @returns the expression; `null` for a value with no JSON form (a file or an omitted value), or an
 *   object with two names that differ only in case, which a PowerShell hashtable cannot hold.
 */
export function renderPowerShellValue(value: TestValue, depth: number): string | null {
  switch (value.kind) {
    case TestValueKind.scalar:
      return renderScalar(value.value);
    case TestValueKind.ambiguous:
      return renderPowerShellValue(value.value, depth);
    case TestValueKind.list: {
      const items = value.items.map((item) => renderPowerShellValue(item, depth));
      return hasEveryText(items) ? renderList(value.items, items) : null;
    }
    case TestValueKind.object:
      return renderObject(value, depth);
    case TestValueKind.file:
    case TestValueKind.omitted:
      return null;
  }
}

/**
 * Counts how deep a value nests, which `ConvertTo-Json` must be told or it cuts the rest to text.
 *
 * @param value - the value.
 * @returns 0 for a scalar, else one more than its deepest item.
 */
export function countNesting(value: TestValue): number {
  switch (value.kind) {
    case TestValueKind.ambiguous:
      return countNesting(value.value);
    case TestValueKind.list:
      return 1 + Math.max(0, ...value.items.map(countNesting));
    case TestValueKind.object:
      return 1 + Math.max(0, ...value.entries.map((entry) => countNesting(entry.value)));
    case TestValueKind.scalar:
    case TestValueKind.file:
    case TestValueKind.omitted:
      return 0;
  }
}

/** Writes an object, its fields in order; `null` when a hashtable cannot hold it. */
function renderObject({ entries }: ITestObjectValue, depth: number): string | null {
  const names = entries.map(({ wireName }) => wireName.toLowerCase());
  const texts = entries.map(({ value }) => renderPowerShellValue(value, depth + 1));
  if (!hasEveryText(texts) || new Set(names).size < names.length) {
    return null;
  }
  const fields = entries.map(({ wireName }, index) => [wireName, texts[index] ?? ''] as const);
  return renderHashtable('[ordered]@{', fields, depth);
}

/** Whether every value has a PowerShell form. */
function hasEveryText(texts: ReadonlyArray<string | null>): texts is readonly string[] {
  return texts.every((text) => text !== null);
}

/** Writes a list; a comma before the only item keeps a list in it from being unrolled into it. */
function renderList(items: readonly TestValue[], texts: readonly string[]): string {
  const isListOfList = items.length === 1 && items[0]?.kind === TestValueKind.list;
  return `@(${isListOfList ? ',' : ''}${texts.join(', ')})`;
}

/** Writes a scalar: quoted text, a number, `$true`, `$false` or `$null`. */
function renderScalar(value: string | number | boolean | null): string {
  if (typeof value === 'string') {
    return quoteForPowerShell(value);
  }
  return typeof value === 'number' ? String(value) : `$${String(value)}`;
}
