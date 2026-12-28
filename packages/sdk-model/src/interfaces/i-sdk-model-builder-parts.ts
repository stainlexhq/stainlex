import type { EditionService } from '@stainlex/config';
import type { InputHashService } from '@stainlex/openapi';

import type { IDocumentedSchemaParts } from './i-documented-schema-parts.js';
import type { IModelBuilderParts } from './i-model-builder-parts.js';
import type { ClientModelService } from '../services/client-model.service.js';
import type { ConfigKeyOrderService } from '../services/config-key-order.service.js';
import type { EndpointAccountingService } from '../services/endpoint-accounting.service.js';
import type { ExtensionScanService } from '../services/extension-scan.service.js';
import type { ModelNamingService } from '../services/model-naming.service.js';
import type { NormalizerService } from '../services/normalizer.service.js';
import type { OpenApiPublicationModelService } from '../services/openapi-publication-model.service.js';
import type { PaginationSchemeService } from '../services/pagination-scheme.service.js';
import type { PaginationService } from '../services/pagination.service.js';
import type { ParameterSerialisationService } from '../services/parameter-serialisation.service.js';
import type { ReadmeExampleService } from '../services/readme-example.service.js';
import type { ReadmeModelService } from '../services/readme-model.service.js';
import type { ResourceTreeService } from '../services/resource-tree.service.js';
import type { SecuritySchemeSourceService } from '../services/security-scheme-source.service.js';
import type { SpecBindingService } from '../services/spec-binding.service.js';
import type { StreamingHandlerService } from '../services/streaming-handler.service.js';
import type { TargetOptionModelService } from '../services/target-option-model.service.js';
import type { TestSettingsService } from '../services/test-settings.service.js';
import type { WebSocketMethodService } from '../services/web-socket-method.service.js';
import type { WebhookUnwrapMethodService } from '../services/webhook-unwrap-method.service.js';

/**
 * The services the builder runs, one per part of the SDK model.
 *
 * @remarks
 * Grouped because they travel together and the builder's constructor would otherwise pass the
 * parameter cap.
 */
export interface ISdkModelBuilderParts extends IModelBuilderParts {
  /** Reads the config's key order. */
  configKeyOrderService: ConfigKeyOrderService;
  /** Lists the spec's endpoints and reports those left unbound. */
  endpointAccountingService: EndpointAccountingService;
  /** Checks the spec's `x-stainless-*` extensions against F8's catalogue. */
  extensionScanService: ExtensionScanService;
  /** Reads `custom_casings` into the casing model. */
  modelNamingService: ModelNamingService;
  /** Builds the resource tree: the resources and the client's methods (F6). */
  resourceTreeService: ResourceTreeService;
  /** Lists the methods operations declare with `x-stainless-method`, the config winning (F8). */
  specBindingService: SpecBindingService;
  /** Builds the client. */
  clientModelService: ClientModelService;
  /** Hashes the input files' raw bytes. */
  inputHashService: InputHashService;
  /** Answers whether an edition switch the SDK model honours is on (F3). */
  editionService: EditionService;
  /** Answers whether normalizer V2 is on, which makes the build share `$ref`'d types (D34). */
  normalizerService: NormalizerService;
  /** Resolves the README example requests to their methods (F34). */
  readmeExampleService: ReadmeExampleService;
  /** Reads the README settings (F34). */
  readmeModelService: ReadmeModelService;
  /** Reads the config's pagination schemes (F13). */
  paginationSchemeService: PaginationSchemeService;
  /** Decides which methods are paginated, by which scheme (F13). */
  paginationService: PaginationService;
  /** Refuses the `query_settings` values that are not Stainless's defaults (F19). */
  parameterSerialisationService: ParameterSerialisationService;
  /** Warns when the WebSocket dependencies are required with no websocket method (F14, MB-6). */
  webSocketMethodService: WebSocketMethodService;
  /**
   * Tells whether a webhook-unwrap method was built, which gives the SDK something to generate
   * (OD-17).
   */
  webhookUnwrapMethodService: WebhookUnwrapMethodService;
  /** Reads and checks the SDK-wide `streaming.on_event` handlers (F14). */
  streamingHandlerService: StreamingHandlerService;
  /** Reads the generated tests' settings and notes the substituted mock server (F35). */
  testSettingsService: TestSettingsService;
  /** Reads the Python and Go targets' package and options (F22, F23). */
  targetOptionModelService: TargetOptionModelService;
  /** Reads what the OpenAPI target publishes (F32, F36). */
  openApiPublicationModelService: OpenApiPublicationModelService;
  /** What the documentation's schemas are typed with, once it asks for them (R76). */
  documentedSchemaParts: IDocumentedSchemaParts;
  /** Lists the headers the client sends through an auth scheme, once per build (OD-59). */
  securitySchemeSourceService: SecuritySchemeSourceService;
}
