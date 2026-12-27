import type { IOutputFile } from '@stainlex/writer-kit';

/** How one language writes a type with fields, for `listWrittenFields`. */
export interface IFieldLayout {
  /** Finds the types of a name: their bases, then the body. */
  toBlockPattern(typeName: string): RegExp;
  /** Reads a field's line: its name, then the rest of its declaration. */
  fieldPattern: RegExp;
}

/** The layouts of the files the writers return, formatted by Prettier, ruff and gofmt's rules. */
export const fieldLayouts: Readonly<Record<string, IFieldLayout>> = {
  typescript: {
    toBlockPattern: (name) =>
      new RegExp(`interface ${name}(?: extends (\\w+))? \\{\\n([\\s\\S]*?)\\n\\s*\\}(?=\\n)`, 'g'),
    fieldPattern: /^\s+('[^']+'|\w+)(\??: .*?);$/gm,
  },
  python: {
    toBlockPattern: (name) =>
      new RegExp(`class ${name}\\((\\w+)[^)]*\\):\\n((?:    .*\\n|\\n)*)`, 'g'),
    fieldPattern: /^ {4}(\w+)(: .*?)(?: = .*)?$/gm,
  },
  go: {
    toBlockPattern: (name) => new RegExp(`type ${name} (struct) \\{\\n([\\s\\S]*?)\\n\\}`, 'g'),
    fieldPattern: /^\t(\w+)( +\S.*?) +`.*`$/gm,
  },
};

/**
 * Lists the fields of each type of a name in a generated SDK, read from the files the writer returns
 * with patterns of this spec's own, so a declaration is checked against the SDK and not against the
 * reader that made it.
 *
 * @param language - the SDK's language.
 * @param files - the SDK's files, as `write` returns them.
 * @param typeName - the type's name, without its namespace.
 * @returns the fields of each such type, inherited ones included, each without whitespace.
 */
export function listWrittenFields(
  language: string,
  files: readonly IOutputFile[],
  typeName: string,
): string[][] {
  const layout = fieldLayouts[language];
  if (layout === undefined) {
    throw new Error(`no layout for ${language}`);
  }
  return files.flatMap(({ content }) =>
    [...content.matchAll(layout.toBlockPattern(typeName))].map(([, base = '', body = '']) => {
      const own = [...body.replace(/"""[\s\S]*?"""/g, '').matchAll(layout.fieldPattern)]
        .filter(([, name]) => name !== 'JSON')
        .map(([, name = '', rest = '']): [string, string] => [name, squash(`${name} ${rest}`)]);
      const inherited = listWrittenFields(language, files, base === '' ? '-' : base).at(0) ?? [];
      const ownNames = own.map(([name]) => name);
      return [
        ...inherited.filter((field) => !ownNames.includes(/^('[^']+'|\w+)/.exec(field)?.[1] ?? '')),
        ...own.map(([, text]) => text),
      ];
    }),
  );
}

/**
 * Takes out of source what a formatter may add or drop: whitespace, a trailing comma, a leading `|`
 * and Python's comments in an argument list.
 *
 * @param source - the source.
 * @returns the source to compare.
 */
export function squash(source: string): string {
  return source
    .replace(/^\s*# .*$/gm, '')
    .replace(/\s+/g, '')
    .replace(/,([)\]}>])/g, '$1')
    .replace(/([:=<(])\|/g, '$1');
}
