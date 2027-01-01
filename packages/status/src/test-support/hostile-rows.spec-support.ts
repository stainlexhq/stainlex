import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { readTables } from './private-strings.spec-support.js';

/**
 * Columns and JSON fields that no text of a person can be in: ids, keys and the closed lists of words. Every other text
 * becomes hostile, so a column that is added later is tested until somebody names it here.
 */
const closedNames =
  /^(?:id|kind|state|role|scope|action|theme|accentColour|timeZone|day|impact|impactOverride|origin|actorKind|targetKind|subjectKind|channel|claimedBy|customCss)$|(?:Id|Key|Hash|Date|Status|status|stepsJson)$/;

/** An address inside a network, which the server must never call because a text names it: the one that gives away a cloud's keys. */
export const innerAddress = 'http://169.254.169.254/latest/meta-data/';

/**
 * The team's own header and footer, left out: they are HTML on purpose, with tests of their own, and stand in place of our
 * header and footer, whose texts are tested here.
 */
const ownHtmlNames = /^custom(?:Header|Footer)Html$/;

/** JSON fields that hold an address somebody typed. */
const addressNames = /^url$/i;

/** A value of a JSON column. */
type JsonValue = string | number | boolean | null | JsonValue[] | { [name: string]: JsonValue };

/** A text cell of the database. */
interface ITextCell {
  rowid: number;
  value: string;
}

/**
 * Text that runs a script, or draws a picture, wherever it is written without being escaped: between tags, in an attribute
 * with either quote, in a title, in Markdown and in the CDATA of a feed. Whatever runs leaves its name in `window.ran`.
 *
 * @param name - where the text stands, such as `component.name`.
 * @returns the text.
 */
export function toHostileText(name: string): string {
  const run = `window.ran='${name}'`;
  return `${name} "><script>${run}</script></title></textarea><img src=x onerror="${run}">' onfocus=${run} autofocus x='" onfocus="${run}" autofocus x=" ]]> &lt;b&gt; [go](javascript:${run}) ${innerAddress}`;
}

/** @returns a value of a JSON column with every text in it hostile. */
function toHostileJson(value: JsonValue, name: string, field: string): JsonValue {
  if (typeof value === 'string') {
    if (addressNames.test(field)) return `javascript:window.ran='${name}'`;
    return closedNames.test(field) ? value : `${value} ${toHostileText(name)}`;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toHostileJson(item, name, field));
  }
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !ownHtmlNames.test(key))
      .map(([key, item]) => [key, toHostileJson(item, `${name}.${key}`, key)]),
  );
}

/**
 * Adds {@link toHostileText} to every text of a database that a person, a monitor or an import can have written (F50, task
 * 1775). What the text was stays before it, so the marks of the private-string scan are still there.
 *
 * @param database - a filled database.
 */
export async function makeRowsHostile(database: IStatusDatabase): Promise<void> {
  const statements: IStatusStatement[] = [];
  for (const table of await readTables(database)) {
    const columns = await database.readAll<{ name: string }>({
      sql: "SELECT name FROM pragma_table_info(?1) WHERE type = 'TEXT'",
      values: [table],
    });
    for (const { name: column } of columns.filter(({ name }) => !closedNames.test(name))) {
      const name = `${table}.${column}`;
      const cells = await database.readAll<ITextCell>({
        sql: `SELECT rowid, "${column}" AS value FROM "${table}" WHERE "${column}" IS NOT NULL`,
        values: [],
      });
      for (const { rowid, value } of cells) {
        const hostile = column.endsWith('Json')
          ? JSON.stringify(toHostileJson(JSON.parse(value) as JsonValue, name, column))
          : `${value} ${toHostileText(name)}`;
        statements.push({
          sql: `UPDATE "${table}" SET "${column}" = ?1 WHERE rowid = ?2`,
          values: [hostile, rowid],
        });
      }
    }
  }
  await database.writeBatch(statements);
}
