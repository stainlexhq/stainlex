import type { IConfigModule, KeyPathService } from '@stainlex/config';
import type { IOpenapiModule } from '@stainlex/openapi';

import { honouredExtensions } from './constants/honoured-extensions.constant.js';
import type { IDocumentedSchemaParts } from './interfaces/i-documented-schema-parts.js';
import type { IMethodMappingServices } from './interfaces/i-method-mapping-services.js';
import type { IModelBuilderParts } from './interfaces/i-model-builder-parts.js';
import type { ISdkModelBuilderParts } from './interfaces/i-sdk-model-builder-parts.js';
import type { ISdkModelModule } from './interfaces/i-sdk-model-module.js';
import type { ISdkModelSharedServices } from './interfaces/i-sdk-model-shared-services.js';
import { createMethodBindingService, createPaginationParts } from './sdk-model-method.module.js';
import { createSchemaModelServices } from './sdk-model-schema.module.js';
import { AliasMethodMappingService } from './services/alias-method-mapping.service.js';
import { ClientModelService } from './services/client-model.service.js';
import { ClientOptionModelService } from './services/client-option-model.service.js';
import { ConfigKeyOrderService } from './services/config-key-order.service.js';
import { EndpointAccountingService } from './services/endpoint-accounting.service.js';
import { EndpointShapeService } from './services/endpoint-shape.service.js';
import { EnvironmentModelService } from './services/environment-model.service.js';
import { ExtensionScanService } from './services/extension-scan.service.js';
import { ComponentUseService } from './services/component-use.service.js';
import { ExtensionScopeService } from './services/extension-scope.service.js';
import { MethodConfigReadService } from './services/method-config-read.service.js';
import { MethodExtensionService } from './services/method-extension.service.js';
import { ModelAttributeService } from './services/model-attribute.service.js';
import { ModelDeclarationService } from './services/model-declaration.service.js';
import { ModelReferenceService } from './services/model-reference.service.js';
import { ModelExtensionService } from './services/model-extension.service.js';
import { ModelDefinitionService } from './services/model-definition.service.js';
import { ModelRecommendationService } from './services/model-recommendation.service.js';
import { ModelWireUseService } from './services/model-wire-use.service.js';
import { ExtensionValueService } from './services/extension-value.service.js';
import { ReadmeReadOnlyService } from './services/readme-read-only.service.js';
import { ResponsePropertyService } from './services/response-property.service.js';
import { ReadmeExampleFitService } from './services/readme-example-fit.service.js';
import { ReadmeExampleService } from './services/readme-example.service.js';
import { ReadmeModelService } from './services/readme-model.service.js';
import { ResourceMappingService } from './services/resource-mapping.service.js';
import { ResourceTreeReportService } from './services/resource-tree-report.service.js';
import { ResourceTreeService } from './services/resource-tree.service.js';
import { SecurityRequirementService } from './services/security-requirement.service.js';
import { CliTargetModelService } from './services/cli-target-model.service.js';
import { JsrPublishingModelService } from './services/jsr-publishing-model.service.js';
import { OpenApiPublicationModelService } from './services/openapi-publication-model.service.js';
import { McpExposureService } from './services/mcp-exposure.service.js';
import { TargetOptionModelService } from './services/target-option-model.service.js';
import { TypeScriptTargetModelService } from './services/typescript-target-model.service.js';
import { TestSettingsService } from './services/test-settings.service.js';
import { SecurityRoleCheckService } from './services/security-role-check.service.js';
import { SecuritySchemeAuthService } from './services/security-scheme-auth.service.js';
import { SdkModelBuilderService } from './services/sdk-model-builder.service.js';
import { SharedModelClosureService } from './services/shared-model-closure.service.js';
import { SpecBindingService } from './services/spec-binding.service.js';
import { SpecReachabilityService } from './services/spec-reachability.service.js';
import { WebSocketEventService } from './services/web-socket-event.service.js';
import { WebSocketMethodService } from './services/web-socket-method.service.js';
import { WebhookUnwrapMethodService } from './services/webhook-unwrap-method.service.js';

/**
 * Wires the sdk-model package: constructs its services and hands them to the composition root.
 *
 * @param openapiModule - the openapi services: the reference resolver every `$ref` goes through,
 *   and the input hasher for `specHash` and `configHash`.
 * @param configModule - the config services the extension scan reuses, and the edition service
 *   that answers which SDK-model edition switches are on.
 * @returns the sdk-model services. All are stateless, so one instance serves the whole run.
 * @remarks
 * `KeyPathService` is constructed in `createSchemaModelServices` rather than taken from the config
 * module, because it is stateless apart from a pattern cache and the config module does not expose
 * it. The config module's key-ownership registry and unhonoured-key report serve the extension scan:
 * one suggests a misspelt name, the other decides F2's severity tier. Every stateless service is
 * built once; most are shared through `ISdkModelSharedServices`.
 */
export function createSdkModelModule(
  openapiModule: IOpenapiModule,
  configModule: IConfigModule,
): ISdkModelModule {
  const shared = createSchemaModelServices(openapiModule, configModule);
  const { keyPathService, modelNamingService, specPointerService } = shared;
  const specReachabilityService = new SpecReachabilityService(specPointerService);
  const clientOptionModelService = new ClientOptionModelService(keyPathService);
  const extensionValueService = new ExtensionValueService(openapiModule.referenceResolverService);
  const endpointShapeService = new EndpointShapeService(
    specPointerService,
    openapiModule.referenceResolverService,
    shared.schemaDiagnosticService,
    shared.mediaTypeChoiceService,
  );
  const endpointAccountingService = new EndpointAccountingService(
    specPointerService,
    keyPathService,
    endpointShapeService,
  );
  const mapping = createMethodMappingServices(openapiModule, shared, endpointShapeService);
  const extensionScanService = createExtensionScanService(
    configModule,
    shared,
    specReachabilityService,
    extensionValueService,
  );
  const sdkModelBuilderService = new SdkModelBuilderService({
    configKeyOrderService: new ConfigKeyOrderService(keyPathService),
    endpointAccountingService,
    extensionScanService,
    ...createModelParts(shared, specReachabilityService, mapping.modelReferenceService),
    modelNamingService,
    resourceTreeService: createResourceTreeService(
      shared,
      endpointAccountingService,
      mapping,
      clientOptionModelService,
    ),
    ...createSpecBindingParts(configModule, shared, clientOptionModelService),
    inputHashService: openapiModule.inputHashService,
    readmeExampleService: createReadmeExampleService(keyPathService),
    readmeModelService: new ReadmeModelService(),
    editionService: configModule.editionService,
    normalizerService: shared.normalizerService,
    ...createPaginationParts(shared),
    parameterSerialisationService: shared.parameterSerialisationService,
    webSocketMethodService: mapping.webSocketMethodService,
    webhookUnwrapMethodService: mapping.webhookUnwrapMethodService,
    streamingHandlerService: shared.streamingHandlerService,
    testSettingsService: new TestSettingsService(keyPathService),
    targetOptionModelService: new TargetOptionModelService(
      new TypeScriptTargetModelService(),
      new CliTargetModelService(),
      new JsrPublishingModelService(),
    ),
    openApiPublicationModelService: new OpenApiPublicationModelService(),
    documentedSchemaParts: createDocumentedSchemaParts(shared, openapiModule),
  });
  return { sdkModelBuilderService, modelNamingService, extensionScanService };
}

/**
 * Wires the extension scan: it reads the key-ownership registry to suggest a misspelt name and the
 * unhonoured-key report to decide F2's severity tier, and shares the spec-pointer service.
 *
 * @param configModule - the config services the scan reads.
 * @param shared - the shared services, whose spec-pointer service the scan uses.
 * @param specReachabilityService - finds the nodes a generated target writes.
 * @param extensionValueService - reads and checks an extension's value.
 * @returns the scan, which the SDK-model builder runs and `stainlex migrate` lists names with.
 */
function createExtensionScanService(
  configModule: IConfigModule,
  shared: ISdkModelSharedServices,
  specReachabilityService: SpecReachabilityService,
  extensionValueService: ExtensionValueService,
): ExtensionScanService {
  const { specPointerService } = shared;
  return new ExtensionScanService(
    {
      specPointerService,
      keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
      unhonouredKeyReportService: configModule.unhonouredKeyReportService,
      specReachabilityService,
      extensionValueService,
      extensionScopeService: new ExtensionScopeService(specPointerService, extensionValueService),
      componentUseService: new ComponentUseService(specPointerService),
    },
    honouredExtensions,
  );
}

/**
 * Wires the services more than one part shares an instance of: a method's config reading, a schema
 * URI's resolution, and the websocket and webhook-unwrap mapping (F6, F7, F14, F17).
 *
 * @param openapiModule - the openapi services: the JSONPath service and the reference resolver.
 * @param shared - the shared services.
 * @param endpointShapeService - follows a webhook operation's request body, as an endpoint's.
 * @returns the method-mapping services.
 */
function createMethodMappingServices(
  openapiModule: IOpenapiModule,
  shared: ISdkModelSharedServices,
  endpointShapeService: EndpointShapeService,
): IMethodMappingServices {
  const { keyPathService, specPointerService } = shared;
  const modelReferenceService = new ModelReferenceService(
    specPointerService,
    openapiModule.transformTargetService,
    openapiModule.referenceResolverService,
    shared.modelNamingService,
  );
  const methodConfigReadService = new MethodConfigReadService(
    keyPathService,
    shared.targetAttributeService,
  );
  const webSocketMethodService = new WebSocketMethodService(
    keyPathService,
    methodConfigReadService,
    new WebSocketEventService({
      keyPathService,
      modelReferenceService,
      typeReferenceService: shared.typeReferenceService,
      schemaDiagnosticService: shared.schemaDiagnosticService,
      specPointerService,
      unionModelService: shared.unionModelService,
    }),
    shared.securitySchemeSourceService,
  );
  const webhookUnwrapMethodService = new WebhookUnwrapMethodService({
    keyPathService,
    specPointerService,
    schemaDiagnosticService: shared.schemaDiagnosticService,
    endpointShapeService,
    typeReferenceService: shared.typeReferenceService,
    methodConfigReadService,
  });
  return {
    endpointShapeService,
    modelReferenceService,
    methodConfigReadService,
    webSocketMethodService,
    webhookUnwrapMethodService,
  };
}

/**
 * Wires the resource tree, with the mapping, binding and method services it hands each resource and
 * method to.
 *
 * @param shared - the shared services.
 * @param endpointAccountingService - the endpoint accounting the builder also runs.
 * @param mapping - each method's config reading, and the websocket and webhook-unwrap mapping.
 * @param clientOptionModelService - reads each resource's default headers; the one instance the
 *   client parts also use.
 * @returns the resource-tree service.
 */
function createResourceTreeService(
  shared: ISdkModelSharedServices,
  endpointAccountingService: EndpointAccountingService,
  mapping: IMethodMappingServices,
  clientOptionModelService: ClientOptionModelService,
): ResourceTreeService {
  const { keyPathService, modelNamingService } = shared;
  const methodBindingService = createMethodBindingService(shared, mapping.endpointShapeService);
  return new ResourceTreeService({
    resourceTreeReportService: new ResourceTreeReportService(keyPathService),
    modelNamingService,
    targetAttributeService: shared.targetAttributeService,
    resourceMappingService: new ResourceMappingService({
      keyPathService,
      methodBindingService,
      endpointAccountingService,
      methodConfigReadService: mapping.methodConfigReadService,
      aliasMethodMappingService: new AliasMethodMappingService(mapping.methodConfigReadService),
      webSocketMethodService: mapping.webSocketMethodService,
      webhookUnwrapMethodService: mapping.webhookUnwrapMethodService,
      mcpExposureService: new McpExposureService(),
    }),
    clientOptionModelService,
  });
}

/**
 * Wires the services that declare, define and recommend models (F7).
 *
 * @param shared - the shared services.
 * @param specReachabilityService - tells which schemas configured methods reach, for recommendations.
 * @param modelReferenceService - reads each model's `openapi_uri`, as the websocket mapping reads its
 *   schema URIs.
 * @returns the builder's model parts.
 */
function createModelParts(
  shared: ISdkModelSharedServices,
  specReachabilityService: SpecReachabilityService,
  modelReferenceService: ModelReferenceService,
): IModelBuilderParts {
  const { specPointerService, schemaDiagnosticService, targetAttributeService } = shared;
  return {
    modelDeclarationService: new ModelDeclarationService({
      modelReferenceService,
      typeReferenceService: shared.typeReferenceService,
      modelAttributeService: new ModelAttributeService(
        targetAttributeService,
        shared.schemaExtensionService,
      ),
      modelExtensionService: new ModelExtensionService({
        specPointerService,
        schemaDiagnosticService,
        schemaExtensionService: shared.schemaExtensionService,
        targetAttributeService,
        modelNamingService: shared.modelNamingService,
      }),
      modelNamingService: shared.modelNamingService,
      schemaDiagnosticService,
      keyPathService: shared.keyPathService,
    }),
    modelDefinitionService: new ModelDefinitionService({
      specPointerService,
      typeReferenceService: shared.typeReferenceService,
      nestedTypeNamingService: shared.nestedTypeNamingService,
      namingOverrideExtensionService: shared.namingOverrideExtensionService,
      modelNamingService: shared.modelNamingService,
      sharedModelClosureService: new SharedModelClosureService(shared.keyPathService),
    }),
    modelRecommendationService: new ModelRecommendationService(
      specReachabilityService,
      specPointerService,
    ),
    modelWireUseService: new ModelWireUseService(),
    namingOverrideExtensionService: shared.namingOverrideExtensionService,
  };
}

/**
 * Wires the config-versus-spec resolution (F8) and the client, which reads each security scheme's
 * `x-stainless-auth` through it, and hands on the security scheme source, which lists the headers
 * the client sends through an auth scheme (OD-59 follow-up).
 *
 * @param configModule - the key-ownership registry, which names the owner of a method key an
 *   `x-stainless-method` sets but the SDK model does not read.
 * @param shared - the shared services.
 * @param clientOptionModelService - builds the client options and default headers; the one instance
 *   the resource tree also uses.
 * @returns the builder's spec-binding, client and security-scheme-source parts.
 */
function createSpecBindingParts(
  configModule: IConfigModule,
  shared: ISdkModelSharedServices,
  clientOptionModelService: ClientOptionModelService,
): Pick<
  ISdkModelBuilderParts,
  'specBindingService' | 'clientModelService' | 'securitySchemeSourceService'
> {
  const { schemaDiagnosticService, keyPathService, specPointerService } = shared;
  return {
    specBindingService: new SpecBindingService(
      specPointerService,
      keyPathService,
      new MethodExtensionService(
        schemaDiagnosticService,
        configModule.keyOwnershipRegistryService,
        shared.targetAttributeService,
      ),
      schemaDiagnosticService,
    ),
    clientModelService: new ClientModelService({
      modelNamingService: shared.modelNamingService,
      clientOptionModelService,
      environmentModelService: new EnvironmentModelService(keyPathService),
      keyPathService,
      securitySchemeAuthService: new SecuritySchemeAuthService(
        specPointerService,
        keyPathService,
        schemaDiagnosticService,
        shared.securitySchemeSourceService,
      ),
      securitySchemeSourceService: shared.securitySchemeSourceService,
      securityRoleCheckService: new SecurityRoleCheckService(keyPathService),
      securityRequirementService: new SecurityRequirementService(keyPathService),
      specPointerService,
      durationService: shared.durationService,
    }),
    securitySchemeSourceService: shared.securitySchemeSourceService,
  };
}

/**
 * Wires the README example resolver with its read-only drop and its slot-fit checks (F34).
 *
 * @param keyPathService - locates every README example finding at its config key.
 * @returns the README example service.
 */
function createReadmeExampleService(keyPathService: KeyPathService): ReadmeExampleService {
  return new ReadmeExampleService(
    new ReadmeReadOnlyService(),
    new ReadmeExampleFitService(keyPathService),
    new ResponsePropertyService(keyPathService),
  );
}

/** Picks the services the documentation's schemas are typed with, once they are asked for (R76). */
function createDocumentedSchemaParts(
  { typeReferenceService, specPointerService }: ISdkModelSharedServices,
  { referenceResolverService }: IOpenapiModule,
): IDocumentedSchemaParts {
  return { typeReferenceService, specPointerService, referenceResolverService };
}
