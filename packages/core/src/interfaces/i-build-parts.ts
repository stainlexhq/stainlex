import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { ReferenceResolverService } from '@stainlex/openapi';
import type { SdkModelBuilderService } from '@stainlex/sdk-model';

import type { BuildInputService } from '../services/build-input.service.js';
import type { BuildOutcomeService } from '../services/build-outcome.service.js';
import type { BuildSourceService } from '../services/build-source.service.js';
import type { IntegrationService } from '../services/integration.service.js';
import type { TargetBuildService } from '../services/target-build.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';

/**
 * The collaborators of `BuildService`, grouped so the constructor stays within the parameter cap.
 */
export interface IBuildParts {
  /** The collector factory and the `--fail-on` policy. */
  diagnosticsModule: IDiagnosticsModule;
  /** Runs the stages before the SDK model: workspace, config, editions, spec and key reports. */
  buildSourceService: BuildSourceService;
  /** Builds each target in a scratch directory and commits it onto `generated` (`build --integrate`). */
  integrationService: Pick<IntegrationService, 'integrate'>;
  /** Builds the SDK model. */
  sdkModelBuilderService: SdkModelBuilderService;
  /** Reports the broken references nothing generated reads (F1, D240). */
  referenceResolverService: ReferenceResolverService;
  /** Writes and checks each target. */
  targetBuildService: Pick<TargetBuildService, 'buildTargets' | 'reportUnwritableShapes'>;
  /** Builds the path scope of a run and rewrites a thrown failure's paths. */
  workspaceRelativePathService: WorkspaceRelativePathService;
  /** Turns a run's state into its outcome: suppression, `--fail-on` and relative paths. */
  buildOutcomeService: BuildOutcomeService;
  /** Records the files a run reads, for `lint --watch`. */
  buildInputService: BuildInputService;
}
