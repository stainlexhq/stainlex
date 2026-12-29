/** The answer of a `SELECT EXISTS (…) AS isFound`. */
export interface IFoundRow {
  /** 1 when there is such a row, else 0. */
  isFound: number;
}
