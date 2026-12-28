import type { IOpenApiModule } from './interfaces/i-openapi-module.js';
import { CodeSampleService } from './services/code-sample.service.js';
import { CodeSampleFieldService } from './services/code-sample-field.service.js';
import { CodeSampleFindingService } from './services/code-sample-finding.service.js';
import { CodeSampleSettingsService } from './services/code-sample-settings.service.js';
import { MethodSampleFindingService } from './services/method-sample-finding.service.js';
import { OpenApiWriter } from './services/openapi.writer.js';
import { PublishedFileService } from './services/published-file.service.js';
import { SpecDocumentService } from './services/spec-document.service.js';
import { SpecDocumentUpdateService } from './services/spec-document-update.service.js';
import { SpecLayoutService } from './services/spec-layout.service.js';
import { SpecTextService } from './services/spec-text.service.js';

/**
 * Wires the target-openapi package (F32, F36; M20 tasks 1556 and 1557): constructs the OpenAPI writer and hands it to
 * the composition root.
 *
 * @returns the OpenAPI writer. It is stateless between calls, so one instance serves the whole run.
 */
export function createOpenApiModule(): IOpenApiModule {
  const codeSampleSettingsService = new CodeSampleSettingsService();
  const codeSampleFieldService = new CodeSampleFieldService();
  const specDocumentService = new SpecDocumentService(new SpecLayoutService());
  return {
    openApiWriter: new OpenApiWriter({
      codeSampleFindingService: new CodeSampleFindingService(codeSampleSettingsService),
      methodSampleFindingService: new MethodSampleFindingService(
        codeSampleSettingsService,
        codeSampleFieldService,
      ),
      codeSampleSettingsService,
      publishedFileService: new PublishedFileService({
        codeSampleService: new CodeSampleService(codeSampleSettingsService, codeSampleFieldService),
        specDocumentService,
        specDocumentUpdateService: new SpecDocumentUpdateService(specDocumentService),
        specTextService: new SpecTextService(),
      }),
    }),
  };
}
