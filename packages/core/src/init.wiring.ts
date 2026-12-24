import { createBootstrapModule } from '@stainlex/bootstrap';
import type { ModelNamingService } from '@stainlex/sdk-model';
import { YamlEditService } from '@stainlex/source-positions';
import type { ITargetWriter } from '@stainlex/writer-kit';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import type { IInitParts } from './interfaces/i-init-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { InitCommandService } from './services/init-command.service.js';

/**
 * Binds `init` to `InitCommandService`, over the bootstrap module's guesses and emitter.
 *
 * @param options - the front end's options: the assist providers `init` may ask (none by default).
 * @param writers - the shipped writers; `init` enables the ones `--target` names, else `initTargets`.
 * @param modelNamingService - the sdk-model module's naming service, shared with the bootstrap
 *   module rather than built twice.
 * @param parts - the modules and services `init` shares with the rest of the pipeline.
 * @returns the pipeline method.
 */
export function createInitMethod(
  options: ICoreOptions,
  writers: readonly ITargetWriter[],
  modelNamingService: ModelNamingService,
  parts: Pick<
    IInitParts,
    | 'configModule'
    | 'openapiModule'
    | 'diagnosticsModule'
    | 'buildService'
    | 'workspaceRelativePathService'
  >,
): Pick<IStainlexCore, 'init'> {
  const initCommandService = new InitCommandService({
    ...parts,
    bootstrapModule: createBootstrapModule(
      parts.openapiModule.specPointerService,
      parts.configModule.editionService,
      new YamlEditService(),
      modelNamingService,
    ),
    writers,
    assistProviders: options.assistProviders ?? [],
  });
  return { init: (request) => initCommandService.init(request) };
}
