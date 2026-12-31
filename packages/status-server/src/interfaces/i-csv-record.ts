/** One record of a CSV file: a line, or several when a cell has line breaks. */
export interface ICsvRecord {
  /** Its cells, without their quotation marks. */
  cells: readonly string[];
  /** The number of the line it begins in, from 1. */
  line: number;
}
