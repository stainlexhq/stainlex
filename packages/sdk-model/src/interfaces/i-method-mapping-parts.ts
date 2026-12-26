import type { CarriedExtensionService } from '../services/carried-extension.service.js';
import type { DurationService } from '../services/duration.service.js';
import type { EndpointShapeReportService } from '../services/endpoint-shape-report.service.js';
import type { ErrorResponseService } from '../services/error-response.service.js';
import type { MediaTypeChoiceService } from '../services/media-type-choice.service.js';
import type { MethodParameterService } from '../services/method-parameter.service.js';
import type { MethodTypeNamingService } from '../services/method-type-naming.service.js';
import type { ResponseEnvelopeService } from '../services/response-envelope.service.js';
import type { SchemaExtensionService } from '../services/schema-extension.service.js';
import type { StreamingModelService } from '../services/streaming-model.service.js';

/**
 * The services that build each method's parts: its parameters, its response type, and its params
 * and response type names.
 *
 * @remarks
 * Grouped because they travel together into the method-binding service, which hands each method to
 * each of them.
 */
export interface IMethodMappingParts {
  /** Builds each method's parameters. */
  methodParameterService: MethodParameterService;
  /** Types each method's response, unwrapping its envelope where the config asks (F6). */
  responseEnvelopeService: ResponseEnvelopeService;
  /** Models the error responses each method's operation declares (F45). */
  errorResponseService: ErrorResponseService;
  /** Names each method's params and response types, keeping every type name unique. */
  methodTypeNamingService: MethodTypeNamingService;
  /** Reads the operation's snippets, examples, request media types and naming overrides (F8). */
  carriedExtensionService: CarriedExtensionService;
  /** Reads the operation's deprecation (F6, F8). */
  schemaExtensionService: SchemaExtensionService;
  /** Reports the parts of a bound endpoint the SDK model drops or cannot type. */
  endpointShapeReportService: EndpointShapeReportService;
  /**
   * Reads each method's request encoding and response kind, raises the F15 findings about its
   * bodies, and tells a method whose upload cannot be built.
   */
  mediaTypeChoiceService: MediaTypeChoiceService;
  /** Checks each streaming method's params and models how it streams (F14). */
  streamingModelService: StreamingModelService;
  /** Reads each method's `default_request_options.timeout` (F12). */
  durationService: DurationService;
}
