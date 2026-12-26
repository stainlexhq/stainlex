import type { ISuppressionRule } from '@stainlex/diagnostics';

import type { IDependentCli } from './i-dependent-cli.js';
import type { IReleaseAssetSource } from './i-release-asset-source.js';

/**
 * The release settings of the SDK repository the run is in, resolved from the target in
 * `stainless.yml` whose `production_repo` names it (F38, F39).
 */
export interface IReleaseTarget {
  /** The target's name, such as `typescript`. */
  readonly name: string;
  /** `publish.release.branch`, else the `#branch` of `production_repo`, else `main` (F38). */
  readonly releaseBranch: string;
  /** `publish.release.prerelease`; `false` when absent. */
  readonly prerelease: boolean;
  /** `publish.github.release_assets`, each with its name and path, not yet read. */
  readonly assets: readonly IReleaseAssetSource[];
  /** The CLI's module path as the config gives it, before any `/vN`; `null` for every other target (M10 task 833). */
  readonly cliModulePath: string | null;
  /** The CLI built on this target: `targets.cli` for the Go SDK, else `null` (M10 task 833). */
  readonly dependentCli: IDependentCli | null;
  /** `codeflow.reviewers`; empty when absent. */
  readonly reviewers: readonly string[];
  /** The config's `diagnostics.ignored` rules, which acknowledge a detected break (F41). */
  readonly suppressionRules: readonly ISuppressionRule[];
}
