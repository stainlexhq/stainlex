import type { IStatusReader } from '@stainlex/status';

import { exportColumns, subscriberTables } from '../constants/export-columns.constant.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { IStatusExport } from '../interfaces/i-status-export.js';
import type { IStatusExportRequest } from '../interfaces/i-status-export-request.js';

/** One table, its rows as the text of a JSON array. */
interface IExportedTableRow {
  name: string;
  rowsJson: string;
}

/**
 * Gives a team everything it has in the status page, the change log included, and no secret (F50, design appendix §C,
 * `status export`).
 *
 * @remarks
 * It reads the tables and columns that `exportColumns` names and no other. All of them are read by one statement, so they
 * are of one moment, whatever a server writes meanwhile. The rows are sorted by every column, so the same database gives the
 * same bytes.
 */
export class ExportService {
  /** @param reader - reads the database. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads everything.
   *
   * @param request - whether the subscribers stay inside.
   * @returns everything there is.
   */
  async exportAll({ isWithoutSubscribers }: IStatusExportRequest): Promise<IStatusExport> {
    const tables = Object.entries(exportColumns).filter(
      ([name, { columns }]) =>
        columns.length > 0 && !(isWithoutSubscribers && subscriberTables.has(name)),
    );
    const rows = await this.reader.readAll<IExportedTableRow>({
      sql: tables.map(([name, { columns }]) => toTableQuery(name, columns)).join('\nUNION ALL '),
      values: [],
    });
    return {
      tables: Object.fromEntries(
        rows.map(({ name, rowsJson }) => [name, JSON.parse(rowsJson) as IJsonObject[]]),
      ),
    };
  }
}

/** @returns the query that gives one table as one row. */
function toTableQuery(table: string, columns: readonly string[]): string {
  const fields = columns.map((column) => `'${column}', ${toValue(column)}`).join(', ');
  return `SELECT '${table}' AS name, (SELECT json_group_array(json(line)) FROM (
    SELECT json_object(${fields}) AS line FROM "${table}" ORDER BY ${columns.join(', ')}
  )) AS rowsJson`;
}

/** @returns a column's value: JSON as itself, and as text should it ever be damaged, so that nothing stops an export. */
function toValue(column: string): string {
  return column.endsWith('Json')
    ? `CASE WHEN json_valid(${column}) THEN json(${column}) ELSE ${column} END`
    : column;
}
