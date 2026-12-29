/** What may hide a word that is not SQL: a text value or a comment. */
const textOrComment = /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g;

/** The start of a write, up to the name of its table. */
const writeStart =
  /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`[]?(\w+)/i;

/**
 * Finds the table an SQL statement writes (F50, design part 1 §4.2).
 *
 * @remarks
 * It reads the package's own SQL, which is fixed text, and guards against a mistake, not against an attacker. A statement
 * it cannot read gives a name no list has, or `null`.
 *
 * @param sql - one statement.
 * @returns the table of its `INSERT`, `REPLACE`, `UPDATE` or `DELETE`; `null` when it has none.
 */
export function findWrittenTable(sql: string): string | null {
  return writeStart.exec(sql.replace(textOrComment, ' '))?.[1] ?? null;
}

/** Brackets with none inside them. */
const innermostBrackets = /\([^()]*\)/;

/** An `UPDATE` without brackets, up to the end of its `SET` list. */
const updateList = /^\s*UPDATE\s+\w+\s+SET\s+(.+?)(?:\s(?:FROM|WHERE|RETURNING)\b.*)?$/is;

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
  let flat = sql.replace(textOrComment, ' ');
  while (innermostBrackets.test(flat)) flat = flat.replace(innermostBrackets, ' ');
  const settings = updateList.exec(flat)?.[1]?.split(',');
  const columns = settings?.map((setting) => /^\s*(\w+)\s*=/.exec(setting)?.[1]);
  return columns?.every((column) => column !== undefined) === true ? columns : null;
}
