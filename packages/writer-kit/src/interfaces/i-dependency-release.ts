/**
 * What a dependent target knows of one target it is built on, at write time (F20, F30; M8 task 733,
 * M10 seam S6): the CLI's view of the Go SDK it wraps.
 *
 * @remarks
 * Read from the dependency's own output, never from the dependent's config: the two are separate
 * repositories (M10 D200), so the dependency's release manifest is the one source of its version.
 */
export interface IDependencyRelease {
  /** The dependency's released version: its root package's entry in its release manifest. */
  version: string;
  /**
   * The dependency's `go.sum` lines the dependent's own `go.sum` must carry. Empty in `build`; M10
   * task 833 fills them in action release mode.
   */
  goSumLines: readonly string[];
}
