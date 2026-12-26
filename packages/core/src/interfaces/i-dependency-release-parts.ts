import type { GoModuleFilesService, ReleaseManifestService } from '@stainlex/release';
import type { GitBranchService, GitRepositoryService } from '@stainlex/repo';
import type { ModulePathService } from '@stainlex/target-go/naming';

/** What `DependencyReleaseService` reads a CLI repository's releases with (M10 task 833). */
export interface IDependencyReleaseParts {
  /** Tells whether a branch exists. */
  readonly gitBranchService: Pick<GitBranchService, 'findTip'>;
  /** Reads a file of a branch. */
  readonly history: Pick<GitRepositoryService['history'], 'readFileAt'>;
  /** Resolves the Go SDK's module path, as the Go writer does. */
  readonly modulePathService: ModulePathService;
  /** Reads `go.mod` and `go.sum`. */
  readonly goModuleFilesService: GoModuleFilesService;
  /** Reads `.release-please-manifest.json`. */
  readonly releaseManifestService: ReleaseManifestService;
}
