/** One version of a Go module, as `go.mod` requires it. */
export interface IGoRequirement {
  /** The module's path. */
  readonly path: string;
  /** Its version, with its leading `v`. */
  readonly version: string;
}
