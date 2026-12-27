/** Why a CLI stays at its version of the Go SDK, although Go could raise it (F38, M10 task 833). */
export enum CliBumpObstacle {
  /** The CLI does not import the Go SDK by the path it is released under. */
  otherModulePath = 'otherModulePath',
  /** The Go SDK's release is a prerelease, and the CLI requires a stable version (ruling R70). */
  prereleaseForStableCli = 'prereleaseForStableCli',
}
