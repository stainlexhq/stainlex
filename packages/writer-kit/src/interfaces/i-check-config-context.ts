/**
 * Where a target's checks run, and how they find their toolchain: the inputs of the check-only
 * configs (ruling G42).
 *
 * @remarks
 * The checks get their toolchain by absolute path from configs held outside the SDK's tree, so a
 * build works wherever the SDK is written, with no `node_modules` above it, and the SDK's tree is
 * the same bytes as the one it ships.
 */
export interface ICheckConfigContext {
  /** The SDK directory being checked: an absolute operating-system path. */
  sdkPath: string;
  /** The directory the check-only configs are written to: absolute, and outside `sdkPath`. */
  configDirectory: string;
  /**
   * Finds an installed package's directory in stainlex's own installation.
   *
   * @param packageName - the package, for example `ts-jest` or `@types/node`.
   * @returns its directory, an absolute operating-system path.
   */
  resolvePackageDirectory(packageName: string): string;
  /**
   * Finds the output path of a target this one is built on, so a dependent's check-only configs can
   * point at its dependency's written SDK: the CLI's check-only `go.work` (M8 task 733, M10 seam S4).
   *
   * @param target - the dependency's target, for example `go`.
   * @returns its output path, an absolute operating-system path.
   * @throws MissingOutputPathException (core) when the dependency has no output path.
   */
  resolveDependencyOutputPath(target: string): string;
}
