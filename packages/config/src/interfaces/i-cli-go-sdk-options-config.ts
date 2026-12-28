/**
 * `targets.cli.options` (F30): the Go SDK the CLI depends on and the Go version it is built with.
 *
 * @remarks
 * Named for its place, `targets.cli.options`, because `IGoOptionsConfig` already types
 * `targets.go.options`.
 */
export interface ICliGoSdkOptionsConfig {
  /** Overrides the CLI's Go module path. */
  readonly go_module_path_override?: string;
  /** The Go SDK package the CLI depends on. */
  readonly go_sdk_package?: string;
  /** The Go SDK version the CLI depends on. */
  readonly go_sdk_version?: string;
  /** The Go language version the CLI is built with. */
  readonly go_language_version?: string;
}
