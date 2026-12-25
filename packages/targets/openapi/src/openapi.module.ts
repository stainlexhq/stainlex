import type { IOpenApiModule } from './interfaces/i-openapi-module.js';
import { OpenApiWriter } from './services/openapi.writer.js';
import { PublishedFileService } from './services/published-file.service.js';
import { SpecDocumentService } from './services/spec-document.service.js';
import { SpecDocumentUpdateService } from './services/spec-document-update.service.js';
import { SpecTextService } from './services/spec-text.service.js';

/**
 * Wires the target-openapi package (F32, M20 task 1556): constructs the OpenAPI writer and hands it to
 * the composition root.
 *
 * @returns the OpenAPI writer. It is stateless between calls, so one instance serves the whole run.
 */
export function createOpenApiModule(): IOpenApiModule {
  const specDocumentService = new SpecDocumentService();
  return {
    openApiWriter: new OpenApiWriter(
      new PublishedFileService({
        specDocumentService,
        specDocumentUpdateService: new SpecDocumentUpdateService(specDocumentService),
        specTextService: new SpecTextService(),
      }),
    ),
  };
}
