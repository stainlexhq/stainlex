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
