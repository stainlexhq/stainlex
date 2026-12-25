/**
 * The scaffold of a target that owns only part of its repository (M20 D222): what a generated commit
 * must leave to the user.
 */
export interface IScaffoldCommit {
  /** The POSIX prefixes the target owns, each ending in `/`. Everything else is scaffold or the user's. */
  readonly ownedPaths: readonly string[];
  /** The scaffold files this build produced, POSIX and repo-relative. */
  readonly scaffoldPaths: readonly string[];
  /**
   * Those of them the user's branch already has, under their own path or an equivalent's
   * (`UserScaffoldService`): not committed unless the generated branch holds them already.
   */
  readonly userScaffoldPaths: readonly string[];
}
