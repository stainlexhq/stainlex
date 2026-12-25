/**
 * What a dependent target knows of one target it is built on, at write time (F20, F30; M8 task 733,
 * M10 seam S6): the CLI's view of the Go SDK it wraps.
 *
 * @remarks
 * Filled only in action release mode, by M10 task 833, from the dependency's own tag: the two are
 * separate repositories (M10 D200). In `build` there is no release to read, since a dependency's
 * output path holds only generated files (ruling G41), so `ITargetWriterContext.dependencyReleases`
 * is empty and the CLI writer takes the version from `go_sdk_version`, else the U-8 default (M10
 * task 795).
 */
export interface IDependencyRelease {
  /** The dependency's released version, from its tag (M10 task 833). */
  version: string;
  /** The dependency's `go.sum` lines the dependent's own `go.sum` must carry (M10 task 833). */
  goSumLines: readonly string[];
}
