/** What `go mod download -json` prints of one module (`go help mod download`), as far as it is read. */
export interface IGoModuleDownload {
  /** The hash of the module's source, as `go.sum` writes it. */
  readonly Sum?: string;
  /** The hash of its `go.mod`. */
  readonly GoModSum?: string;
  /** Why the module could not be loaded. */
  readonly Error?: string;
}
