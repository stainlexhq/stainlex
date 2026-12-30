import type { ISqlToken } from '../interfaces/i-sql-token.js';

/**
 * One piece of SQL after another. White space and comments match without a group. A `[` that never ends takes the rest of the
 * text, so that the search for its end is not made again at each `[` in it.
 */
const pieces =
  /\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|(?<text>'(?:[^']|'')*')|(?<quoted>"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]?)|(?<word>[\w$\u0080-\uffff]+)|(?<other>[\s\S])/g;

/** The words a statement's own work starts with. */
const verbs: ReadonlySet<string> = new Set(['SELECT', 'INSERT', 'REPLACE', 'UPDATE', 'DELETE']);

/** The word that must stand between a verb and its table. */
const wordsBeforeTable: ReadonlyMap<string, string> = new Map([
  ['INSERT', 'INTO'],
  ['REPLACE', 'INTO'],
  ['DELETE', 'FROM'],
]);

/**
 * Finds the table an SQL statement writes (F50, design part 1 §4.2).
 *
 * @remarks
 * It guards the package's own SQL against a mistake. Whatever it cannot read for certain, a table with a schema's name
 * before it included, gives `null`, and every caller refuses that.
 *
 * @param sql - one statement.
 * @returns the table of its `INSERT`, `REPLACE`, `UPDATE` or `DELETE`; `null` when it has none, or when that is not sure.
 */
export function findWrittenTable(sql: string): string | null {
  const [verb, ...rest] = readFromVerb(sql);
  if (verb === undefined || toKeyword(verb) === 'SELECT') return null;
  const [table, next] = readFromTable(toKeyword(verb), rest);
  return table === undefined || next?.text === '.' ? null : toName(table);
}

/**
 * Tells whether a statement only reads (F50, design part 1 §4.2).
 *
 * @param sql - one statement.
 * @returns `true` for a `SELECT`, also after `WITH`; `false` for the rest, and when it is not sure.
 */
export function isQuery(sql: string): boolean {
  return toKeyword(readFromVerb(sql)[0]) === 'SELECT';
}

/**
 * Finds the columns a plain `UPDATE` sets (F50, design part 1 §4.2).
 *
 * @remarks
 * As with {@link findWrittenTable}, whatever it cannot read counts as unknown, so the caller refuses it.
 *
 * @param sql - one statement.
 * @returns the columns; `null` when the statement is not an `UPDATE table SET column = value, …`.
 */
export function findUpdatedColumns(sql: string): string[] | null {
  const tokens = toTokens(sql);
  if (toKeyword(tokens[0]) !== 'UPDATE' || toKeyword(tokens[2]) !== 'SET') return null;
  const outer = dropBrackets(tokens.slice(3));
  const end = outer.findIndex((token) => ['FROM', 'WHERE', 'RETURNING'].includes(toKeyword(token)));
  // `IS DISTINCT FROM` is part of a value, so the list goes on behind it.
  if (toKeyword(outer[end - 1]) === 'DISTINCT') return null;
  const list = end === -1 ? outer : outer.slice(0, end);
  const starts = list.flatMap((token, at) => {
    if (at === 0) return [0];
    return token.text === ',' ? [at + 1] : [];
  });
  const columns = starts.map((at) => {
    const column = list[at];
    return column?.kind === 'word' && list[at + 1]?.text === '=' ? column.text : undefined;
  });
  return columns.every((column) => column !== undefined) ? columns : null;
}

/** @returns the statement from the word that says what it does; empty when there is none, or a quote never ends. */
function readFromVerb(sql: string): ISqlToken[] {
  const tokens = toTokens(sql);
  if (toKeyword(tokens[0]) !== 'WITH') return verbs.has(toKeyword(tokens[0])) ? tokens : [];
  const isOwnVerb = createOuterTest();
  const start = tokens.findIndex((token) => isOwnVerb(token) && verbs.has(toKeyword(token)));
  return start === -1 ? [] : tokens.slice(start);
}

/** @returns the tokens that stand in no brackets, the brackets left out. */
function dropBrackets(tokens: ISqlToken[]): ISqlToken[] {
  return tokens.filter(createOuterTest());
}

/** @returns a test that, given a statement's tokens in order, says of each whether it stands outside all brackets. */
function createOuterTest(): (token: ISqlToken) => boolean {
  let depth = 0;
  return ({ text }) => {
    if (text === '(') depth += 1;
    const isOuter = depth === 0;
    if (text === ')') depth -= 1;
    return isOuter;
  };
}

/** @returns the pieces of an SQL text; none when a quote never ends, since then nothing in it is sure. */
function toTokens(sql: string): ISqlToken[] {
  const tokens = [...sql.matchAll(pieces)].flatMap(toToken);
  return tokens.some(isUnendedQuote) ? [] : tokens;
}

/** @returns whether a token starts a quote that never ends. */
function isUnendedQuote({ kind, text }: ISqlToken): boolean {
  return kind === 'quoted'
    ? text.startsWith('[') && !text.endsWith(']')
    : kind === 'other' && /["'`]/.test(text);
}

/** @returns what follows a verb from the table's name on; empty when the words between are not the ones that belong there. */
function readFromTable(verb: string, rest: ISqlToken[]): ISqlToken[] {
  // `INSERT OR REPLACE INTO`, `UPDATE OR IGNORE`.
  const afterChoice = toKeyword(rest[0]) === 'OR' ? rest.slice(2) : rest;
  const wordBeforeTable = wordsBeforeTable.get(verb);
  if (wordBeforeTable === undefined) return afterChoice;
  return toKeyword(afterChoice[0]) === wordBeforeTable ? afterChoice.slice(1) : [];
}

/** @returns the token of a match; none for white space and comments. */
function toToken({ groups }: RegExpMatchArray): ISqlToken[] {
  const kinds = ['word', 'quoted', 'text', 'other'] as const;
  return kinds.flatMap((kind) => {
    const text = groups?.[kind];
    return text === undefined ? [] : [{ kind, text }];
  });
}

/** @returns a bare word in upper case; empty for everything else, since a quoted word is never a keyword. */
function toKeyword(token: ISqlToken | undefined): string {
  return token?.kind === 'word' ? token.text.toUpperCase() : '';
}

/** @returns the name a token stands for; `null` when it is no plain name. */
function toName({ kind, text }: ISqlToken): string | null {
  if (kind === 'word') return text;
  // A doubled quote inside a name is no name of ours, so it is not worth undoing.
  const name = text.slice(1, -1);
  return kind === 'quoted' && /^\w+$/.test(name) ? name : null;
}
