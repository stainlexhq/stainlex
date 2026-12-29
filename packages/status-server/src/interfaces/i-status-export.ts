import type { IJsonObject } from './i-json-value.js';

/** Everything of a status page but its secrets (F50, design appendix §C, `status export`). */
export interface IStatusExport {
  /** The rows by table, each a value by column. A column whose name ends in `Json` holds the JSON itself. */
  tables: Readonly<Record<string, readonly IJsonObject[]>>;
}
