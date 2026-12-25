/**
 * The Go SDK the CLI depends on, from `targets.cli.options` (F30). Each is filled only from the
 * config: a key the config leaves out is absent, and the CLI writer resolves it from the Go target.
 */
export interface ICliGoSdkDependencyModel {
  /** The Go SDK package the CLI depends on: `go_sdk_package`. */
  goSdkPackage?: string;
  /** The Go SDK version the CLI depends on: `go_sdk_version`. */
  goSdkVersion?: string;
  /** The CLI's own Go module path override: `go_module_path_override`. */
  goModulePathOverride?: string;
  /** The Go version the CLI is built with: `go_language_version`. */
  goLanguageVersion?: string;
}
