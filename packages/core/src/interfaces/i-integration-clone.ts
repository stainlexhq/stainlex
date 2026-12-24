import type { IConfigBranchNames } from '@stainlex/repo';

/**
 * One target of an `--integrate` build: the clone it commits onto and the scratch directory it is
 * built in.
 */
export interface IIntegrationClone {
  /** The target name, for example `typescript`. */
  readonly target: string;
  /** The clone, from the workspace file: absolute and POSIX. */
  readonly outputPath: string;
  /** Where the target is built before it is committed: absolute and POSIX, under the run's scratch root. */
  readonly scratchPath: string;
  /** The resolved `targets.<target>.production_repo` (`resolveProductionRepo`), `org/repo[#branch]`, or `null` when unset. */
  readonly productionRepo: string | null;
  /** `targets.<target>.keep_files`; empty when unset. */
  readonly keepFiles: readonly string[];
  /** The clone's integrated branch: `next`, or the release branch before a first release (F37). */
  readonly integratedBranch: string;
  /**
   * The config branch's three branches under `build --config-branch` (569-W), whose parent is the
   * integrated branch; `null` when the build integrates onto the integrated branch itself.
   */
  readonly configBranch: IConfigBranchNames | null;
}
