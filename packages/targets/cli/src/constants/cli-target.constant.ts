/** The CLI target's name: its `targets.cli` key, its writer's and its conformance driver's (F30). */
export const cliTarget = 'cli';

/**
 * Who owns what the CLI target does not write yet: F30, built by M10. Named in the support matrix
 * and in every preview guard.
 */
export const cliShapeOwner = 'F30 (M10)';

/**
 * The folder under a conformance fixture's root the CLI is written to (M10 task 817), beside the Go
 * SDK it wraps under the Go driver's own folder (`dependencyTargets`, seam S7).
 */
export const cliSdkDirectoryName = 'cli';

/**
 * The CLI driver's program, which the driver's prepare commands build into `build/` as the Go
 * driver's are (M10 task 818 writes them); `.exe` on Windows.
 */
export const cliDriverBinaryName = process.platform === 'win32' ? 'driver.exe' : 'driver';

/** The key that sets the Go SDK's version in the CLI's `go.mod`. */
export const sdkVersionKey = `targets.${cliTarget}.options.go_sdk_version`;
