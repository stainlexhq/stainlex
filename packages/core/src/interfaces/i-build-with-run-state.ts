import type { ITargetsConfig } from '@stainlex/config';
import type { ISuppressionRule } from '@stainlex/diagnostics';

import type { IBuildWithModel } from './i-build-with-model.js';
import type { IRelativePathScope } from './i-relative-path-scope.js';

/**
 * A build's outcome and model, with the state of the run a caller needs to report more findings of
 * its own beside the build's (F41 `diff`).
 */
export interface IBuildWithRunState extends IBuildWithModel {
  /** The `diagnostics.ignored` rules the run read from the config; empty when the config did not validate. */
  suppressionRules: readonly ISuppressionRule[];
  /** What the run's reported paths are made relative to. */
  pathScope: IRelativePathScope;
  /** The config's `targets` section; empty when the config did not validate or has none. */
  targets: ITargetsConfig;
  /** The config's `organization.github_org`, which files a bare `production_repo`; unset when the config did not validate or sets none. */
  githubOrg: string | undefined;
}
