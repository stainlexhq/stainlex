import type { IAssistProvider, IBootstrapModule } from '@stainlex/bootstrap';
import type { IConfigModule } from '@stainlex/config';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type {
  ImportTargetCompletionService,
  ReadmeSettingsConfigService,
  SpecCodeSamplesService,
} from '@stainlex/migrate';
import type { IOpenapiModule } from '@stainlex/openapi';
import type { ITargetWriter } from '@stainlex/writer-kit';

import type { BuildService } from '../services/build.service.js';
import type { InitImportService } from '../services/init-import.service.js';
import type { StainlessProjectService } from '../services/stainless-project.service.js';
import type { InitOptionReportService } from '../services/init-option-report.service.js';

/**
 * The collaborators of `InitCommandService`, grouped so the constructor stays within the parameter
 * cap.
 */
export interface IInitParts {
  /** Discovery, the config loader and validation, and the workspace file writer. */
  configModule: IConfigModule;
  /** The spec loader. */
  openapiModule: IOpenapiModule;
  /** The guesses and the emitter. */
  bootstrapModule: IBootstrapModule;
  /** The collector and the `--fail-on` policy. */
  diagnosticsModule: IDiagnosticsModule;
  /** Runs the diagnostic pass over the written config. */
  buildService: BuildService;
  /** Lays the config a spec's `x-readme` settings map to over the emitted config. */
  readmeSettingsConfigService: ReadmeSettingsConfigService;
  /** Guesses the keys the enabled targets need and the spec does not name. */
  importTargetCompletionService: ImportTargetCompletionService;
  /** Reports the options a project already set up leaves unapplied. */
  initOptionReportService: InitOptionReportService;
  /** Converts the spec's hand-written `x-codeSamples` (user ruling N2). */
  specCodeSamplesService: SpecCodeSamplesService;
  /** Imports a detected source, and holds the config check and the findings merge (M19 design §3.1). */
  initImportService: InitImportService;
  /** Finds a Stainless project outside the start directory. */
  stainlessProjectService: StainlessProjectService;
  /** The registered writers: their targets are the ones `init` enables, and their profiles refuse the option names their clients use. */
  writers: readonly ITargetWriter[];
  /** The registered assist providers; none unless the front end registers one (D13). */
  assistProviders: readonly IAssistProvider[];
}
