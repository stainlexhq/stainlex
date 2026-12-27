import type { IPythonStatement } from '../interfaces/i-python-statement.js';

/** A string literal, a comment, a bracket, a line break with its indent, or a run of plain text. */
const tokenPattern =
  /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|[[({]|[\])}]|\n[ ]*|[^"'#[\](){}\n]+/g;

/** A string literal at a given place. */
const stringPattern = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/y;

/** A token of `tokenPattern` that opens a bracket. */
const openers = '[({';

/** A token of `tokenPattern` that closes one. */
const closers = '])}';

/**
 * Splits Python source into its logical lines: a line inside brackets goes on, a comment is dropped.
 *
 * @param source - the source, as the writer writes it or as ruff formats it.
 * @returns the lines that are not blank, a docstring among them.
 * @remarks
 * Enough of the grammar for the source the writer writes: it uses no backslash continuation, and a
 * comment only on a line of its own.
 */
export function splitPythonStatements(source: string): IPythonStatement[] {
  const statements: IPythonStatement[] = [];
  let depth = 0;
  let current: IPythonStatement = { indent: 0, text: '' };
  for (const [token] of source.matchAll(tokenPattern)) {
    const isLineBreak = token.startsWith('\n');
    if (isLineBreak && depth === 0) {
      statements.push(current);
      current = { indent: token.length - 1, text: '' };
    } else if (!token.startsWith('#')) {
      depth += toDepthChange(token);
      current.text = appendToken(current.text, isLineBreak ? ' ' : token);
    }
  }
  return [...statements, current]
    .map(({ indent, text }) => ({ indent, text: text.trim() }))
    .filter(({ text }) => text !== '');
}

/** Says how a token changes the bracket depth. */
function toDepthChange(token: string): number {
  if (openers.includes(token)) {
    return 1;
  }
  return closers.includes(token) ? -1 : 0;
}

/**
 * Adds a token to a logical line as if it had been written on one: no space after an opening bracket,
 * and no space or trailing comma before a closing one. A string is kept as it is.
 */
function appendToken(text: string, token: string): string {
  if (token.startsWith('"') || token.startsWith("'")) {
    return `${text}${token}`;
  }
  if (closers.includes(token)) {
    return `${text.replace(/,? *$/, '')}${token}`;
  }
  const isAfterSpace = /[[({ ]$/.test(text);
  const plain = token.replace(/ +/g, ' ');
  return `${text}${isAfterSpace ? plain.trimStart() : plain}`;
}

/**
 * Splits text at a separator that is in no bracket and no string.
 *
 * @param text - the text, such as an argument list.
 * @param separator - the separator, such as `,` or ` | `.
 * @returns the parts, trimmed; none for blank text.
 */
export function splitOutsideBrackets(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let index = 0;
  while (index < text.length) {
    if (depth === 0 && text.startsWith(separator, index)) {
      parts.push(text.slice(start, index));
      index += separator.length;
      start = index;
    } else {
      stringPattern.lastIndex = index;
      const string = stringPattern.exec(text)?.[0];
      depth += toDepthChange(text.charAt(index));
      index += string?.length ?? 1;
    }
  }
  return [...parts, text.slice(start)].map((part) => part.trim()).filter((part) => part !== '');
}
