/** The one row that says how far a status database's schema has come (F50, appendix §A, table `schemaStep`). */
export interface ISchemaVersionRow {
  /** The highest step applied; `null` when the table is empty. */
  readonly version: number | null;
}
