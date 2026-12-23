import type { EditionService } from '@stainlex/config';
import type { SpecPointerService } from '@stainlex/openapi';
import type { ModelNamingService } from '@stainlex/sdk-model';
import type { YamlEditService } from '@stainlex/source-positions';

import type { IBootstrapModule } from './interfaces/i-bootstrap-module.js';
import { AuthGuessService } from './services/auth-guess.service.js';
import { InitYamlEmitterService } from './services/init-yaml-emitter.service.js';
import { MethodGuessService } from './services/method-guess.service.js';
import { ModelGuessService } from './services/model-guess.service.js';
import { PaginationGuessService } from './services/pagination-guess.service.js';
import { ResourceGuessService } from './services/resource-guess.service.js';
import { ResponseSchemaService } from './services/response-schema.service.js';
import { SchemaReferenceService } from './services/schema-reference.service.js';
import { SpecWalkService } from './services/spec-walk.service.js';

/**
 * Wires the bootstrap package: constructs its services and hands them to the composition root.
 *
 * @param specPointerService - the openapi package's shared pointer service (M17: one instance).
 * @param editionService - the config package's edition service, which names the newest edition of
 *   each scope for the auth guess.
 * @param yamlEditService - the repo's YAML writer, which prints the emitted config.
 * @param modelNamingService - the sdk-model package's naming service, so `init` names a guessed
 *   model as the SDK model names it (one instance across the pipeline).
 * @returns the package's services.
 * @remarks
 * There is no dependency-injection framework. The composition root in `packages/core` calls this
 * once. The caller reads the spec through the OpenAPI package's loader, so this package takes the
 * loaded document and never parses a spec itself.
 */
export function createBootstrapModule(
  specPointerService: SpecPointerService,
  editionService: EditionService,
  yamlEditService: YamlEditService,
  modelNamingService: ModelNamingService,
): IBootstrapModule {
  const specWalkService = new SpecWalkService(specPointerService);
  const schemaReferenceService = new SchemaReferenceService(specPointerService);
  const responseSchemaService = new ResponseSchemaService(specWalkService, schemaReferenceService);
  return {
    specWalkService,
    resourceGuessService: new ResourceGuessService(specWalkService),
    methodGuessService: new MethodGuessService(),
    initYamlEmitterService: new InitYamlEmitterService(yamlEditService),
    authGuessService: new AuthGuessService(editionService, specWalkService),
    modelGuessService: new ModelGuessService(
      specWalkService,
      schemaReferenceService,
      responseSchemaService,
      modelNamingService,
    ),
    paginationGuessService: new PaginationGuessService(
      schemaReferenceService,
      responseSchemaService,
    ),
  };
}
