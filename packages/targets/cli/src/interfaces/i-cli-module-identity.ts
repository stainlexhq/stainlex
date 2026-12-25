/** What names a generated CLI's Go module and the Go SDK it requires (M10 design §4.3). */
export interface ICliModuleIdentity {
  /** The CLI's own module path, with the major-version suffix its version asks for. */
  modulePath: string;
  /** The CLI's own version (R-1), which decides that suffix; the initial one in `build`. */
  version: string;
  /** The binary's name, and its folder's in `cmd/`. */
  binaryName: string;
  /** The Go SDK's module path: `go_sdk_package`, else exactly the path the Go target writes. */
  sdkModulePath: string;
  /** The Go SDK's root package name, `targets.go.package_name`. */
  sdkPackageName: string;
  /** The Go SDK's version, with its leading `v`. */
  sdkVersion: string;
  /** The `go` directive: `go_language_version`, else `minimumCliGoVersion`. */
  goVersion: string;
}
