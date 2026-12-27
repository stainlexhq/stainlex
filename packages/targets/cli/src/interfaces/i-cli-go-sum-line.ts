/** One line of `go.sum`, with what orders it. */
export interface ICliGoSumLine {
  /** The module's path. */
  path: string;
  /** Its version, with `/go.mod` for the line of its `go.mod` file. */
  version: string;
  /** The hash. */
  hash: string;
}
