/**
 * What the CLI's shape finder finds in the SDK model before anything is written (F30, M10 design
 * §3.9, §4.2). Each kind is raised as one diagnostic code (`cliShapeDiagnostics`).
 */
export enum CliShapeKind {
  /** A method that is not an HTTP request: a webhook unwrap or a WebSocket. Left out with a Warning. */
  unsupportedMethodType = 'unsupportedMethodType',
  /** A method with a cookie parameter. Left out with a Warning. */
  unsupportedCookie = 'unsupportedCookie',
  /** A method whose request body is of a type no command can send. Left out with a Warning. */
  unsupportedContentType = 'unsupportedContentType',
  /** Two commands, or two command groups, of one name. Stops the target. */
  commandNameCollision = 'commandNameCollision',
  /** No Go module path to import the SDK by. Stops the target. */
  goModuleUnresolved = 'goModuleUnresolved',
  /** A module path Go does not allow, the CLI's or the Go SDK's. Stops the target. */
  goModulePathNotAllowed = 'goModulePathNotAllowed',
  /** A binary name that cannot name its folder. Stops the target. */
  binaryNameNotAllowed = 'binaryNameNotAllowed',
  /** A Go SDK version its module path does not allow. Stops the target. */
  goSdkVersionMismatch = 'goSdkVersionMismatch',
  /** A Go version the CLI's modules, or its Go SDK, do not build with. Stops the target. */
  goVersionTooLow = 'goVersionTooLow',
  /** `publish.homebrew` without a tap repository a cask can be pushed to. Stops the target. */
  homebrewTapInvalid = 'homebrewTapInvalid',
  /** `publish.homebrew` without `publish.macos`: macOS blocks the cask's program. A Note. */
  homebrewNotSigned = 'homebrewNotSigned',
  /** A repository or binary name that was derived, not set. A Note, on every run (D209). */
  derivedName = 'derivedName',
}
