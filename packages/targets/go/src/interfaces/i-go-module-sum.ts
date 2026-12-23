/**
 * One module version's `go.sum` entry: the checksum of its `go.mod` file, and, when the build needs
 * its source, the checksum of its source tree.
 */
export interface IGoModuleSum {
  /** The module path, for example `github.com/tidwall/gjson`. */
  path: string;
  /** The exact version, for example `v1.18.0`. */
  version: string;
  /** The `h1:` hash of the module's source zip; `null` when only its `go.mod` is read (a version that is just a graph node). */
  sourceHash: string | null;
  /** The `h1:` hash of the module's `go.mod`, the line that ends in `/go.mod`. */
  goModHash: string;
}
