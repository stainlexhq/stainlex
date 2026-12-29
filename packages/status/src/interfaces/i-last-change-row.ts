/** The time of a page's newest content change as a query gives it (F50, appendix §A, table `change`). */
export interface ILastChangeRow {
  /** When it was made, in milliseconds since 1970. */
  at: number;
}
