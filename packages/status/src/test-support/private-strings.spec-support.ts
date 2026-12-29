import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * The private-string scan (F50, design part 1 §5.3): fills a database so that every private value in it can be recognised,
 * and looks for those values in what is public.
 *
 * Every task that writes a public file runs it: `fillFullDatabase` of `full-database.spec-support.ts`, then the task's own
 * work, then `findPrivateStrings` on each file, which must find nothing.
 */

/** A row for a test's database. */
export interface ITestRow {
  /** Its table. */
  table: string;
  /** The columns a test chose, public ones and keys. Every other column of the table is private and gets a mark. */
  values: Readonly<Record<string, string | number | null>>;
}

/** A column as SQLite lists it. */
interface IColumnRow {
  name: string;
  type: string;
}

/** A table as SQLite lists it. */
interface ITableRow {
  name: string;
}

/** What a private text begins with. Letters and digits only, so no escaping or Markdown changes it. */
export const privateTextMark = 'MarkedPrivate';

/** The first private number: a time in the year 4758, so it is found as a number and as a date. */
const firstPrivateNumber = 88_000_000_000_000;

const privateValuePattern = /MarkedPrivate\w*|\b88000000\d{6}\b|\b88000000\d{3}\b|\b4758\b/gi;

/**
 * Finds private values in anything public: a file, a header, a message.
 *
 * @param text - the text to search.
 * @returns each private value found, once; its name says the table and the column it came from.
 */
export function findPrivateStrings(text: string): string[] {
  return [...new Set(text.match(privateValuePattern))];
}

/**
 * Writes rows, and puts a mark of its own into every column they leave out. Then writes one row that is all marks into
 * every table that has none, so a table or a column that is added later is private here until a test says otherwise.
 *
 * @param database - a database with its tables.
 * @param rows - the rows, each after those it refers to.
 * @returns the marks, by which a test can show that the scan finds them all.
 */
export async function insertMarkedRows(
  database: IStatusDatabase,
  rows: readonly ITestRow[],
): Promise<string[]> {
  const givenTables = new Set(rows.map(({ table }) => table));
  const tables = await readTables(database);
  const allRows = [
    ...rows,
    ...tables.filter((table) => !givenTables.has(table)).map((table) => ({ table, values: {} })),
  ];
  const marks: string[] = [];
  const statements: IStatusStatement[] = [];
  for (const { table, values } of allRows) {
    const marked: Record<string, string | number | null> = { ...values };
    for (const column of await readColumns(database, table)) {
      if (column.name in values) continue;
      const mark = buildMark(table, column, marks.length);
      marks.push(String(mark));
      marked[column.name] =
        typeof mark === 'string' && column.name.endsWith('Json') ? JSON.stringify(mark) : mark;
    }
    statements.push(toInsert(table, marked));
  }
  await database.writeBatch(statements);
  return marks;
}

/**
 * Reads every value of a database as one text.
 *
 * @param reader - reads the database.
 * @returns the text.
 */
export async function dumpDatabase(reader: IStatusReader): Promise<string> {
  const tables = await readTables(reader);
  const rows = await Promise.all(
    tables.map((table) => reader.readAll({ sql: `SELECT * FROM "${table}"`, values: [] })),
  );
  return JSON.stringify(rows);
}

/** Reads the names of the tables, but for the one that counts the schema's steps. */
export async function readTables(reader: IStatusReader): Promise<string[]> {
  const tables = await reader.readAll<ITableRow>({
    sql: `SELECT name FROM sqlite_master
  WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name <> 'schemaStep' ORDER BY name`,
    values: [],
  });
  return tables.map(({ name }) => name);
}

/** Reads a table's columns. */
function readColumns(reader: IStatusReader, table: string): Promise<IColumnRow[]> {
  return reader.readAll<IColumnRow>({
    sql: 'SELECT name, type FROM pragma_table_info(?1)',
    values: [table],
  });
}

/** Makes a value that is in no other column. */
function buildMark(table: string, { name, type }: IColumnRow, index: number): string | number {
  return type === 'INTEGER'
    ? firstPrivateNumber + index
    : `${privateTextMark}${String(index)}x${table}x${name}`;
}

/** Makes the insert of one row. */
function toInsert(table: string, values: ITestRow['values']): IStatusStatement {
  const columns = Object.keys(values);
  const placeholders = columns.map((_column, index) => `?${String(index + 1)}`);
  return {
    sql: `INSERT INTO "${table}" (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    values: Object.values(values),
  };
}
