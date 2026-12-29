import { resolve } from 'node:path';

import { GlobalTimer, type IMonitorBuildSource } from '@stainlex/monitor';
import {
  createPostmanModule,
  type IPostmanApiModelLoad,
  type IPostmanModuleParts,
  OpenApiToPostmanCollectionConverter,
} from '@stainlex/postman';
import { NodeFileSystem } from '@stainlex/writer-kit';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IModelInspector } from './interfaces/i-model-inspector.js';
import type { ISharedParts } from './interfaces/i-shared-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { toBuildRequest } from './monitor.wiring.js';
import { EnvService } from './services/env.service.js';
import { ToolchainService } from './services/toolchain.service.js';

/**
 * Binds `postman` (F49, design §2.4): the Postman module over its ports, the shared services and the SDK-model loader.
 *
 * @param pipelineParts - the one child-process service, diagnostics module, naming service and HTTP requester.
 * @param buildService - builds the SDK model `generate` reads.
 * @param options - the spec-only `postmanPartOverrides`.
 * @returns the pipeline field.
 * @remarks
 * `postman setup` runs `npm ci` through the one `ChildProcessService`, so `stop` and `kill` reach it, with stainlex's
 * Node and the npm the toolchain resolves (`STAINLEX_TOOLCHAIN_NPM`); the converter directory and the registry come
 * from `EnvService` once, so setup writes where `generate`'s converter reads. `generate` loads the model through
 * `BuildService.inspectModel`, as the monitor does, keeping the build's findings. `postmanPartOverrides` is spread
 * over the bound parts, so a spec's part wins.
 */
export function createPostmanMethods(
  pipelineParts: ISharedParts,
  buildService: IModelInspector,
  options: ICoreOptions,
): Pick<IStainlexCore, 'postman'> {
  const envService = new EnvService();
  const converterDirectory = resolve(envService.resolvePostmanConverterDirectory());
  const parts: IPostmanModuleParts = {
    httpRequester: pipelineParts.httpRequester,
    modelNamingService: pipelineParts.modelNamingService,
    timer: new GlobalTimer(),
    diagnosticsModule: pipelineParts.diagnosticsModule,
    loadApiModel: { load: (source) => loadPostmanApiModel(buildService, source) },
    converter: new OpenApiToPostmanCollectionConverter(converterDirectory),
    fileSystem: new NodeFileSystem(),
    processRunner: pipelineParts.childProcessService,
    toolchain: new ToolchainService(envService),
    converterSetupEnvironment: {
      converterDirectory,
      npmRegistry: envService.resolveNpmRegistry(),
    },
    ...options.postmanPartOverrides,
  };
  return { postman: createPostmanModule(parts) };
}

/**
 * Builds the SDK model for `postman generate`, writing nothing: `BuildService.inspectModel` with the source's inputs.
 *
 * @param buildService - runs the stages up to the SDK model.
 * @param source - where to start, and the `--config` and `--spec` overrides.
 * @returns the model and the loaded spec, or `null` when the run stopped before either, with the run's findings and
 *   the config's enabled targets.
 * @throws DomainException the run's deliberate failure, such as a missing config, as `lint` reports it.
 */
export async function loadPostmanApiModel(
  buildService: IModelInspector,
  source: IMonitorBuildSource,
): Promise<IPostmanApiModelLoad> {
  const { loaded, model, diagnostics, error, enabledTargets } = await buildService.inspectModel(
    toBuildRequest(source),
  );
  if (error !== null) {
    throw error;
  }
  const spec = loaded?.spec ?? null;
  return {
    apiModel: model === null || spec === null ? null : { model, spec },
    diagnostics,
    enabledTargets,
  };
}
