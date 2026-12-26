import type { ReferenceResolverService, SpecPointerService } from '@stainlex/openapi';

import type { TypeReferenceService } from '../services/type-reference.service.js';

/**
 * The services `DocumentedSchemaService` types a schema with.
 */
export interface IDocumentedSchemaParts {
  /** Types each schema. */
  typeReferenceService: TypeReferenceService;
  /** Reads the node at a pointer. */
  specPointerService: SpecPointerService;
  /** Finds the schema a `$ref` points at. */
  referenceResolverService: ReferenceResolverService;
}
