import type { ITargetsConfig } from '@stainlex/config';
import type { IDiagnostic, ISuppressionRule } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';

import type { IRelativePathScope } from './i-relative-path-scope.js';

/**
 * One side of a diff, built into a scratch directory.
 */
export interface IDiffSide {
  /** The directory the side's targets were written under, one subdirectory per target. */
  outputRoot: string;
  /** The SDK model the side was written from. */
  model: ISdkModel;
  /** The side config's `targets` section, which names each target's release branch (F38). */
  targets: ITargetsConfig;
  /** The side config's `organization.github_org`, which files a bare `production_repo` (F37). */
  githubOrg: string | undefined;
  /** The targets the side wrote, sorted. */
  writtenTargets: readonly string[];
  /** The `diagnostics.ignored` rules of the side's config. */
  suppressionRules: readonly ISuppressionRule[];
  /** What the side's reported paths are made relative to. */
  pathScope: IRelativePathScope;
  /** The side build's own findings, in the collector's order, their paths as the build reported them. */
  diagnostics: readonly IDiagnostic[];
}
