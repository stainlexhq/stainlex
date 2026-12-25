import { basename } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import {
  childProcessKillGraceMs,
  ChildProcessService,
  createStainlexCore,
  CryptoRandom,
  EnvService,
  type ILaunchedProcess,
  type ILaunchRequest,
  SystemClock,
} from '@stainlex/core';
import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { GlobalMonotonicClock, NodeHttpRequester } from '@stainlex/monitor';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  createWriterKitModule,
  type IChildProcessOutcome,
  type IChildProcessRequest,
} from '@stainlex/writer-kit';

import { createConformanceBuildServices } from '../../packages/core/src/build-pipeline.wiring.js';
import { silentCheckEnvironmentListener } from '../../packages/core/src/constants/python-check-environment.constant.js';
import type { BuildService } from '../../packages/core/src/services/build.service.js';
import { WorkspaceRelativePathService } from '../../packages/core/src/services/workspace-relative-path.service.js';
import { createTargetModules } from '../../packages/core/src/target-build.wiring.js';
import { offlineGoEnvironment } from './go-parity-run.js';

/** The Go tool executables, by base name without `.exe`: a build must never start one online. */
const goExecutableNames: readonly string[] = ['go', 'gofmt'];

/**
 * Whether a command is a Go tool.
 *
 * @param command - the executable a build is starting.
 * @returns `true` for `go` or `gofmt`, by any path, with or without `.exe`.
 */
function isGoCommand(command: string): boolean {
  return goExecutableNames.includes(basename(command).replace(/[.]exe$/i, ''));
}

/**
 * The build's process service, running each Go tool on the offline Go environment of the parity
 * runner (`offlineGoEnvironment`, beneath the command's own variables, as `OfflineGoProcessRunner`
 * runs the proof's own Go commands): the Go writer's checks (`go build`, `go vet`, `go test`, M18
 * task 1351) then read the seeded module cache, so the proof never reaches a module proxy on the
 * network. Any other command runs unchanged.
 */
export class OfflineGoChildProcessService extends ChildProcessService {
  /**
   * Runs one child process, a Go tool on the offline Go environment.
   *
   * @param request - the child.
   * @returns how it ended.
   */
  override run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    return super.run(this.toOfflineRequest(request));
  }

  /**
   * Launches one long-running child, a Go tool on the offline Go environment.
   *
   * @param request - the child.
   * @returns the launched child.
   */
  override launch(request: ILaunchRequest): ILaunchedProcess {
    return super.launch(this.toOfflineRequest(request));
  }

  /**
   * Puts the offline Go environment beneath a Go tool's own variables.
   *
   * @param request - the child.
   * @returns the child, its environment the offline one beneath its own when it is a Go tool.
   */
  private toOfflineRequest<TRequest extends IChildProcessRequest | ILaunchRequest>(
    request: TRequest,
  ): TRequest {
    return isGoCommand(request.command)
      ? { ...request, environment: { ...offlineGoEnvironment, ...request.environment } }
      : request;
  }
}

/**
 * Builds the build service the M7 Python and Go parity proofs (tasks 634 and 635) write each new SDK
 * with: the target's build service of `createConformanceBuildServices`, the per-writer pipelines
 * core gives `conformance`, wired as `createStainlexCore` wires them.
 *
 * @remarks
 * - The Python and Go writers are `releaseState` preview, so `stainlex build` skips each with
 *   `Config/NotYetHonoured` ("the <target> target has no writer yet") and writes no SDK (ON-22).
 *   `conformance` is the route ON-22 itself takes for a preview writer, and this is literally that
 *   route. It runs the same source stages as `build`, so the unhonoured-key report and every refusal
 *   are the product's own; only the shipped set differs (the one target, not TypeScript).
 * - The generator version is the one core reports, so nothing here re-reads its manifest.
 * - Its process service runs every Go tool on the offline Go environment of the parity runner
 *   (`OfflineGoChildProcessService`), so the Go checks never reach the network.
 * - **Removed when the writers ship** (task 520 for Python). Once a writer ships, its proof builds
 *   through the CLI, as the TypeScript proof does; when neither is preview, this file is deleted.
 *
 * @param target - the preview target, as its writer names it (`python`, `go`).
 * @returns the build service whose shipped target is that target alone.
 * @throws Error when core registers no writer for the target.
 */
export function createPreviewBuildService(target: string): BuildService {
  const clock = new SystemClock();
  const random = new CryptoRandom();
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
    openapiModule,
    configModule,
  );
  const { writers, snippetSources } = createTargetModules(modelNamingService);
  const buildServices = createConformanceBuildServices(
    {
      configModule,
      openapiModule,
      diagnosticsModule: createDiagnosticsModule(),
      sdkModelBuilderService,
      writerKitModule: createWriterKitModule(writers, random),
      childProcessService: new OfflineGoChildProcessService(
        new EnvService(),
        childProcessKillGraceMs,
      ),
      workspaceRelativePathService: new WorkspaceRelativePathService(),
      generatorVersion: createStainlexCore({ clock, random }).version,
      clock,
      modelNamingService,
      httpRequester: new NodeHttpRequester(new GlobalMonotonicClock()),
      checkEnvironmentListener: silentCheckEnvironmentListener,
      snippetSources,
    },
    writers,
  );
  const buildService = buildServices.get(target);
  if (buildService === undefined) {
    throw new Error(`core registers no ${target} writer, so no ${target} build service exists`);
  }
  return buildService;
}
