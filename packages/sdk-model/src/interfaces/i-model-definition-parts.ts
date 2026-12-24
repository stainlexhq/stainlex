import type { SpecPointerService } from '@stainlex/openapi';

import type { ModelNamingService } from '../services/model-naming.service.js';
import type { NamingOverrideExtensionService } from '../services/naming-override-extension.service.js';
import type { NestedTypeNamingService } from '../services/nested-type-naming.service.js';
import type { SharedModelClosureService } from '../services/shared-model-closure.service.js';
import type { TypeReferenceService } from '../services/type-reference.service.js';

/**
 * The services that defining the declared models uses.
 *
 * @remarks
 * Grouped because the definition service's constructor would otherwise pass the parameter cap.
 */
export interface IModelDefinitionParts {
  /** Reads each model's reference as the location of its findings. */
  specPointerService: SpecPointerService;
  /** Builds each model's type. */
  typeReferenceService: TypeReferenceService;
  /** Names the inline objects nested in each model's properties. */
  nestedTypeNamingService: NestedTypeNamingService;
  /** Reads each model schema's naming overrides. */
  namingOverrideExtensionService: NamingOverrideExtensionService;
  /** Writes the dotted link to a model. */
  modelNamingService: ModelNamingService;
  /** Reports a `$shared` model that uses a model outside `$shared`. */
  sharedModelClosureService: SharedModelClosureService;
}
