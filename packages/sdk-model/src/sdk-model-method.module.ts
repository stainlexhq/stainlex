import type { ISdkModelBuilderParts } from './interfaces/i-sdk-model-builder-parts.js';
import type { ISdkModelSharedServices } from './interfaces/i-sdk-model-shared-services.js';
import { BodyParameterService } from './services/body-parameter.service.js';
import { DefaultValueService } from './services/default-value.service.js';
import { EndpointShapeReportService } from './services/endpoint-shape-report.service.js';
import type { EndpointShapeService } from './services/endpoint-shape.service.js';
import { ErrorResponseService } from './services/error-response.service.js';
import { MethodBindingService } from './services/method-binding.service.js';
import { MethodParameterService } from './services/method-parameter.service.js';
import { MethodTypeNamingService } from './services/method-type-naming.service.js';
import { PageAliasService } from './services/page-alias.service.js';
import { PaginationMatchService } from './services/pagination-match.service.js';
import { PaginationPurposeCheckService } from './services/pagination-purpose-check.service.js';
import { PaginationSchemeService } from './services/pagination-scheme.service.js';
import { PaginationService } from './services/pagination.service.js';
import { ResponseEnvelopeService } from './services/response-envelope.service.js';

/**
 * Wires the method binding, with the services that build each method's parts: its parameters,
 * response type, type names, media types and streaming (F6, F7, F14, F15).
 *
 * @param shared - the shared services.
 * @param endpointShapeService - reads each endpoint's error responses.
 * @returns the method-binding service.
 * @remarks
 * Split from `sdk-model.module.ts` (M2b task 71) to keep each wiring function and file within the
 * size budget; the wiring itself is unchanged.
 */
export function createMethodBindingService(
  shared: ISdkModelSharedServices,
  endpointShapeService: EndpointShapeService,
): MethodBindingService {
  const { keyPathService, modelNamingService, specPointerService, typeReferenceService } = shared;
  return new MethodBindingService({
    methodParameterService: new MethodParameterService({
      typeReferenceService,
      keyPathService,
      propertyExtensionService: shared.propertyExtensionService,
      defaultValueService: new DefaultValueService(
        shared.schemaDiagnosticService,
        typeReferenceService,
        specPointerService,
      ),
      specPointerService,
      bodyParameterService: new BodyParameterService(
        typeReferenceService,
        shared.propertyExtensionService,
        specPointerService,
        shared.schemaExtensionService,
      ),
      parameterSerialisationService: shared.parameterSerialisationService,
      schemaDiagnosticService: shared.schemaDiagnosticService,
    }),
    responseEnvelopeService: new ResponseEnvelopeService(
      typeReferenceService,
      keyPathService,
      specPointerService,
    ),
    errorResponseService: new ErrorResponseService(
      endpointShapeService,
      typeReferenceService,
      specPointerService,
    ),
    methodTypeNamingService: new MethodTypeNamingService(
      modelNamingService,
      specPointerService,
      keyPathService,
      shared.nestedTypeNamingService,
    ),
    carriedExtensionService: shared.carriedExtensionService,
    durationService: shared.durationService,
    schemaExtensionService: shared.schemaExtensionService,
    endpointShapeReportService: new EndpointShapeReportService(
      specPointerService,
      shared.schemaDiagnosticService,
    ),
    mediaTypeChoiceService: shared.mediaTypeChoiceService,
    streamingModelService: shared.streamingModelService,
  });
}

/**
 * Wires the services that read the pagination schemes and page the methods by them (F13).
 *
 * @param shared - the shared services.
 * @returns the scheme reader and the paging service.
 */
export function createPaginationParts(
  shared: ISdkModelSharedServices,
): Pick<ISdkModelBuilderParts, 'paginationSchemeService' | 'paginationService'> {
  const { keyPathService } = shared;
  return {
    paginationSchemeService: new PaginationSchemeService(
      shared.propertyExtensionService,
      new PaginationPurposeCheckService(keyPathService),
      keyPathService,
    ),
    paginationService: new PaginationService(
      new PaginationMatchService(),
      new PageAliasService(shared.modelNamingService, shared.nestedTypeNamingService),
      keyPathService,
    ),
  };
}
