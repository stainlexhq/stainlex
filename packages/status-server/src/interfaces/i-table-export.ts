/** What `status export` gives of one table (F50, design appendix §C). */
export interface ITableExport {
  /** The columns it gives, in the order the rows are sorted by; none when the whole table stays inside. */
  columns: readonly string[];
  /** The columns that stay inside, because they are a secret or the hash of one. */
  leftOut: readonly string[];
}
