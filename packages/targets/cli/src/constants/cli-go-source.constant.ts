import { compareOrdinal } from '@stainlex/sdk-model';
import { toGoStringLiteral } from '@stainlex/target-go/naming';

import type { ICliGoImport } from '../interfaces/i-cli-go-import.js';

/** A composite literal's field: its key and its value. */
const fieldPattern = /^(\w+): (.*)$/u;

/**
 * Lines up the values of a composite literal's one-line fields, as `gofmt` does.
 *
 * @param fields - the fields, each `Key: value,`.
 * @returns the fields, each value in one column.
 */
export const alignFields = (fields: readonly string[]): string[] => {
  const parts = fields.map((field) => fieldPattern.exec(field)?.slice(1) ?? [field, '']);
  const width = Math.max(...parts.map(([key = '']) => key.length + 1));
  return parts.map(([key = '', value = '']) => `${`${key}:`.padEnd(width)} ${value}`);
};

/**
 * Writes an import block's group of modules, sorted by path as `gofmt` sorts it, wherever the CLI's own
 * module path falls.
 *
 * @param imports - the packages.
 * @returns one line per package, indented.
 */
export const toImportLines = (imports: readonly ICliGoImport[]): string[] =>
  [...imports]
    .sort((left, right) => compareOrdinal(left.path, right.path))
    .map(({ name, path }) =>
      name === null ? `	${toGoStringLiteral(path)}` : `	${name} ${toGoStringLiteral(path)}`,
    );
