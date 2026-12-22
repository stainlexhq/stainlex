/**
 * One importer marker as written (F48, M17 design 2 §8.6): the report's "Markers written" section lists each with its
 * file and line.
 */
export interface IWrittenMarker {
  /** The check file, relative to `--out`. */
  path: string;
  /** The 1-based line of the marker's `unconverted` entry. */
  line: number;
  /** The RFC 6901 JSON Pointer to the source value the marker stands for. */
  sourcePath: string;
}
