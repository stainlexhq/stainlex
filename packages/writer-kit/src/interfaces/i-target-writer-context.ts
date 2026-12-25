import type { IDependencyRelease } from './i-dependency-release.js';

/**
 * What a target writer needs besides the SDK model.
 *
 * @remarks
 * Kept to values that cannot be derived from the model, and carried as a context object so a later
 * addition does not change the `ITargetWriter.write` signature of every target.
 */
export interface ITargetWriterContext {
  /** The stainlex version that is generating the SDK, stamped into the generated files' headers. */
  generatorVersion: string;
  /**
   * What each target this one is built on has released, keyed by that dependency's target name
   * (`go` for the CLI; M8 task 733, M10 seam S6). Empty in `build`, where no release exists (G41);
   * M10 task 833 fills it in action release mode.
   */
  dependencyReleases: ReadonlyMap<string, IDependencyRelease>;
}
