import { type TestValue, TestValueKind } from '@stainlex/writer-kit';

import type { ICliFlagUse } from '../interfaces/i-cli-flag-use.js';
import type { ICliInnerFlag } from '../interfaces/i-cli-inner-flag.js';

/**
 * Writes a test value as JSON, which a flag reads and piped data is, its keys in the order derived (P3).
 *
 * @param value - the value.
 * @returns the JSON text; a file, which no JSON holds, is a short text.
 */
export const toJsonText = (value: TestValue): string => {
  switch (value.kind) {
    case TestValueKind.scalar:
      return JSON.stringify(value.value);
    case TestValueKind.file:
      return JSON.stringify('file contents');
    case TestValueKind.list:
      return `[${value.items.map(toJsonText).join(', ')}]`;
    case TestValueKind.object:
      return toJsonObject(value.entries.map((entry) => [entry.wireName, entry.value]));
    case TestValueKind.ambiguous:
      return toJsonText(value.value);
    case TestValueKind.omitted:
      return 'null';
  }
};

/**
 * Writes an object's JSON.
 *
 * @param entries - its keys and values, in order.
 * @returns the JSON text.
 */
export const toJsonObject = (entries: ReadonlyArray<readonly [string, TestValue]>): string =>
  `{${entries.map(([key, value]) => `${JSON.stringify(key)}: ${toJsonText(value)}`).join(', ')}}`;

/**
 * Lists the uses of a flag that give it a value: one per item for a list flag.
 *
 * @param flag - the flag.
 * @param value - its value.
 * @returns the uses, in order.
 */
export const toFlagUses = (
  { goType, name }: Pick<ICliInnerFlag, 'goType' | 'name'>,
  value: TestValue,
): ICliFlagUse[] => {
  if (value.kind === TestValueKind.ambiguous) {
    return toFlagUses({ goType, name }, value.value);
  }
  if (goType.startsWith('[]') && value.kind === TestValueKind.list) {
    return value.items.flatMap((item) =>
      toFlagUses({ goType: goType.slice('[]'.length), name }, item),
    );
  }
  if (goType === 'bool' && value.kind === TestValueKind.scalar) {
    // A plain boolean flag takes no value of its own.
    return [{ flag: `--${name}=${String(value.value)}`, value: null, isFile: false }];
  }
  const isFile = value.kind === TestValueKind.file;
  return [{ flag: `--${name}`, value: isFile ? null : toArgumentText(goType, value), isFile }];
};

/** The text of one value: bare for a typed scalar, else JSON, so an untyped flag keeps text as text. */
const toArgumentText = (goType: string, value: TestValue): string => {
  if (value.kind !== TestValueKind.scalar || goType === 'any') {
    return toJsonText(value);
  }
  const text = String(value.value);
  // A leading `@` names a file to read; the backslash keeps it text (design §3.4).
  return text.startsWith('@') ? `\\${text}` : text;
};
