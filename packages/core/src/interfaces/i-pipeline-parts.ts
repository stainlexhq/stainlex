import type { IConfigModule } from '@stainlex/config';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { IHttpRequester } from '@stainlex/monitor';
import type { IOpenapiModule } from '@stainlex/openapi';
import type { ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import type { ModelNamingService, SdkModelBuilderService } from '@stainlex/sdk-model';
import type { IClock, IWriterKitModule } from '@stainlex/writer-kit';

import type { ChildProcessService } from '../services/child-process.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';
import type { ICheckEnvironmentListener } from './i-check-environment-listener.js';

/**
 * What every build pipeline shares, whichever writers it builds (ruling ON-22): the source modules,
 * the output writer, the child-process service and the version.
 * Unconfirmed name.
 */
export interface IPipelineParts {
  /** Loads, validates and reports on the config. */
  configModule: IConfigModule;
  /** Loads the spec and locates its nodes. */
  openapiModule: IOpenapiModule;
  /** Collects and formats the diagnostics. */
  diagnosticsModule: IDiagnosticsModule;
  /** Builds the SDK model. */
  sdkModelBuilderService: SdkModelBuilderService;
  /** Writes and commits the output files. */
  writerKitModule: IWriterKitModule;
  /** Runs every check command and child process, so `stop` can kill them. */
  childProcessService: ChildProcessService;
  /** Builds each run's path scope; shared with the workspace commands. */
  workspaceRelativePathService: WorkspaceRelativePathService;
  /** The stainlex version stamped into the output. */
  generatorVersion: string;
  /** The only source of time; `adopt` ages release PRs by it. */
  clock: IClock;
  /** The one naming service the SDK model and the Postman collection's auth share. */
  modelNamingService: ModelNamingService;
  /** The one `NodeHttpRequester`, shared by the monitor and `postman push`. */
  httpRequester: IHttpRequester;
  /** Hears a Python check environment's wait for another build's lock: the front end's, else a silent one. */
  checkEnvironmentListener: ICheckEnvironmentListener;
  /** Every target's snippet source, in registry order, for SDKJSON (M8 task 720). */
  snippetSources: readonly ISdkJsonSnippetSource[];
}
