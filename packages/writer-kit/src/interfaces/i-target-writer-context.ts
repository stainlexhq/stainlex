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
   * (`go` for the CLI): its version from its output's release manifest (M8 task 733, M10 seam S6).
   * Empty for a target with no dependency, and without an entry for a dependency whose output has
   * no release manifest yet.
   */
  dependencyReleases: ReadonlyMap<string, IDependencyRelease>;
}
