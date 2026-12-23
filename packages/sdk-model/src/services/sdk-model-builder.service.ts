import { EditionSwitch } from '@stainlex/config';
import {
  type DiagnosticCollector,
  DiagnosticSeverity,
  PipelineStoppedException,
} from '@stainlex/diagnostics';

import { listPropertyOnlyNullableReferences } from '../constants/nullable-component.constant.js';
import { ArrayFormat } from '../enums/array-format.enum.js';
import type { IClientModel } from '../interfaces/i-client-model.js';
import type { IDeclaredModel } from '../interfaces/i-declared-model.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IMultipartSettingsModel } from '../interfaces/i-multipart-settings-model.js';
import type { IPackageConstantModel } from '../interfaces/i-package-constant-model.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { IResourceTree } from '../interfaces/i-resource-tree.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { ISdkModelBuilderParts } from '../interfaces/i-sdk-model-builder-parts.js';
import type { ISdkModelSource } from '../interfaces/i-sdk-model-source.js';

/**
 * Builds the SDK model from a validated config and a loaded spec: the one contract between the
 * meaning of `stainless.yml` and the target writers (architecture v2, goal 2).
 *
 * @remarks
 * The build collects rather than stops (F4): every finding goes to the collector, and the model
 * holds whatever could be built. Deciding whether an Error ends the run is the caller's job.
 *
 * Order is the config's source order throughout, never alphabetical and never JavaScript object-key
 * order (P3), so two builds of the same inputs are deep-equal with identical arrays.
 */
export class SdkModelBuilderService {
  /**
   * @param parts - the services that build each part of the model.
   */
  constructor(private readonly parts: ISdkModelBuilderParts) {}

  /**
   * Builds one SDK model.
   *
   * @param source - the spec, the config document, the validated config and its editions.
   * @param collector - receives `Endpoint/NotConfigured`, `Endpoint/IsIgnored`, `Endpoint/NotFound`,
   *   `OAS/ReferenceNotFound`, `Security/SchemeNotFound`, the extension findings and the
   *   config-versus-spec findings (F8), the model, naming and schema findings (F7), and the
   *   resource-tree findings (F6), the spec-shape findings (P12) and the README example findings
   *   (F34).
   * @returns the SDK model.
   * @throws PipelineStoppedException with `NoHTTPMethodFound` (Fatal) when no endpoint is bound to a
   *   method, because there is nothing to generate; every other finding is collected first.
   */
  build(source: ISdkModelSource, collector: DiagnosticCollector): ISdkModel {
    const { spec, configDocument, extensionScanTargets } = source;
    const endpoints = this.parts.endpointAccountingService.listEndpoints(
      spec,
      collector,
      extensionScanTargets.generatedTargets,
    );
    const declarationContext = this.createDeclarationContext(source, collector);
    const declaredModels =
      this.parts.modelDeclarationService.resolveDeclaredModels(declarationContext);
    const context = {
      ...this.createContext(source, declarationContext, declaredModels, endpoints),
      specMethodDeclarations: this.parts.specBindingService.listSpecMethods(
        declarationContext,
        endpoints,
      ),
    };
    const tree = this.parts.resourceTreeService.buildTree(context);
    this.parts.modelRecommendationService.recommend(tree.resources, context);
    const boundEndpointKeys = this.collectBoundEndpointKeys(tree.resources, tree.clientMethods);
    this.parts.extensionScanService.scan(
      spec,
      {
        ...extensionScanTargets,
        writtenEndpoints: endpoints.filter(({ key }) => boundEndpointKeys.has(key)),
        writtenModelReferences: declaredModels.flatMap(({ reference }) =>
          reference === null ? [] : [reference],
        ),
        writtenWebhookOperations: this.parts.webhookUnwrapMethodService.listEventSpecPointers(
          tree.resources,
        ),
        reportedSchemaFindings: declarationContext.reportedSchemaFindings,
      },
      collector,
    );
    const client = this.buildClientModel(source, context, tree);
    const declaredDefinitions = this.parts.modelDefinitionService.defineDeclaredModels(
      declaredModels,
      context,
    );
    const configuredEndpointCount = this.countConfiguredEndpoints(
      endpoints,
      boundEndpointKeys,
      tree,
      context,
    );
    const paged = this.buildPagedModels(tree, client, declaredDefinitions, context);
    return {
      ...paged,
      casing: context.casing,
      querySettings: context.querySettings,
      packageConstants: this.buildPackageConstants(context),
      configuredEndpointCount,
      specHash: this.parts.inputHashService.hashSpecSources(spec.sourceFiles),
      configHash: this.parts.inputHashService.md5Hex(configDocument.rawBytes),
      multipartSettings: this.readMultipartSettings(context),
      streamingHandlers: this.parts.streamingHandlerService.buildHandlers(context),
      ...this.buildArtefactFields(paged, context, source),
    };
  }

  /**
   * Builds the context that declaring the models needs: the spec and the config, the config's key order
   * and the SDK's casing (F7), with no schema finding raised yet.
   */
  private createDeclarationContext(
    source: ISdkModelSource,
    collector: DiagnosticCollector,
  ): IModelDeclarationContext {
    const { spec, configDocument, config } = source;
    const keyOrder = this.parts.configKeyOrderService.index(configDocument.positions);
    return {
      spec,
      collector,
      reportedSchemaFindings: new Set<string>(),
      config,
      configDocument,
      keyOrder,
      casing: this.parts.modelNamingService.buildCasing(config, keyOrder),
    };
  }

  /**
   * Defines the `$shared` models after the others and records each model's wire use (TS-2), then
   * reads the pagination schemes and pages the methods by them (F13): paging waits for every
   * model, because a page's fields may sit on one.
   *
   * @returns every model, the client and the resources with each method's page set, and the
   *   schemes.
   */
  private buildPagedModels(
    tree: IResourceTree,
    client: IClientModel,
    declaredDefinitions: readonly IModelDefinition[],
    context: ISdkModelBuildContext,
  ): Pick<ISdkModel, 'models' | 'client' | 'resources' | 'paginationSchemes'> {
    const models = this.parts.modelWireUseService.recordWireUse(tree, [
      ...this.parts.modelWireUseService.recordSpecReach(tree, declaredDefinitions, context),
      ...this.parts.modelDefinitionService.buildSharedModelDefinitions(context),
    ]);
    const paginationSchemes = this.parts.paginationSchemeService.buildSchemes(context);
    const { resources, clientMethods } = this.parts.paginationService.paginateTree(
      tree,
      paginationSchemes,
      models,
      context,
    );
    this.parts.namingOverrideExtensionService.reportUncarriedMergedOverrides(context);
    return { models, client: { ...client, methods: clientMethods }, resources, paginationSchemes };
  }

  /**
   * Reads what the files beside an SDK's source need (F34, G47-I3): each target's package name,
   * the docs link, the README settings and the README examples, resolved to their methods; and the
   * generated tests' settings (F35).
   */
  private buildArtefactFields(
    paged: Pick<ISdkModel, 'models' | 'client' | 'resources'>,
    context: IModelDeclarationContext,
    source: ISdkModelSource,
  ): Pick<
    ISdkModel,
    | 'targetPackages'
    | 'pythonTarget'
    | 'goTarget'
    | 'organizationName'
    | 'docsUrl'
    | 'readmeExamples'
    | 'readme'
    | 'testSettings'
  > {
    return {
      ...this.parts.targetOptionModelService.buildTargets(context, {
        isNullableMapItemsDefault: this.parts.editionService.isSwitchOn(
          EditionSwitch.goNullableMapItems,
          source.editions,
          source.config,
          'go',
        ),
        isPythonUvDefault: this.parts.editionService.isSwitchOn(
          EditionSwitch.pythonUv,
          source.editions,
          source.config,
          'python',
        ),
      }),
      organizationName: context.config.organization.name,
      docsUrl: context.config.organization.docs ?? null,
      readme: this.parts.readmeModelService.buildReadmeModel(context.config),
      readmeExamples: this.parts.readmeExampleService.resolveReadmeExamples(
        { resources: paged.resources, clientMethods: paged.client.methods, models: paged.models },
        context,
        source.extensionScanTargets.generatedTargets,
      ),
      testSettings: this.parts.testSettingsService.buildTestSettings(context),
    };
  }

  /**
   * Builds the context the type-building steps share: the declared models by reference (the first
   * in source order holding each), the variant-naming order, and under normalizer V2 the registry of
   * shared types (D34), which shares the claimed type names.
   *
   * @remarks
   * A declared model covers only the `$ref`s to its schema and the schemas its `deduplicate` lists:
   * an inline copy it does not list is not that model (erratum 33-R3(1), ruling R8, superseding
   * M14). The spec loader keeps `$ref`s as written, so matching on reference identity sees every use
   * the spec shares. Each model's own reference comes before its `deduplicate` entries, and the first
   * model in source order to cover a reference holds it. Only the `deduplicate` entries are also
   * keyed by pointer, for a listed schema written inline.
   */
  private createContext(
    source: ISdkModelSource,
    declarationContext: IModelDeclarationContext,
    declaredModels: readonly IDeclaredModel[],
    endpoints: readonly IEndpoint[],
  ): Omit<ISdkModelBuildContext, 'specMethodDeclarations'> {
    const firstOf = <TKey>(entries: ReadonlyArray<[TKey, string]>): Map<TKey, string> =>
      new Map([...entries].reverse());
    const declaredModelNames = new Set(declaredModels.map(({ name }) => name));
    const claimedTypeNames = new Set<string>();
    const references = this.parts.modelDeclarationService.listModelReferences(declaredModels);
    const isSwitchOn = (editionSwitch: EditionSwitch): boolean =>
      this.parts.editionService.isSwitchOn(editionSwitch, source.editions, source.config, null);
    return {
      ...declarationContext,
      modelNamesByReference: firstOf(references),
      modelNamesByDuplicatePointer: firstOf(
        declaredModels.flatMap(({ name, duplicateReferences }) =>
          duplicateReferences.map((reference): [string, string] => [
            reference.slice('#'.length),
            name,
          ]),
        ),
      ),
      propertyOnlyNullableReferences: listPropertyOnlyNullableReferences(source.spec),
      ownModelPointer: null,
      direction: null,
      isMultipartBody: false,
      isVariantTitleFirst: isSwitchOn(EditionSwitch.unionVariantNameFromTitle),
      sharedTypes: this.parts.normalizerService.isV2(source.editions, source.config)
        ? {
            namesByReference: new Map(),
            typeNames: new Set(),
            models: [],
            declaredModelNames,
            claimedTypeNames,
          }
        : null,
      endpointsByKey: new Map(endpoints.map((endpoint) => [endpoint.key, endpoint])),
      modelNamesByLink: new Map(this.parts.modelDeclarationService.listModelLinks(declaredModels)),
      declaredModelNames,
      claimedTypeNames,
      claimedTypeNamesByFamily: new Map(),
      namingOverrideCarriers: new Map(),
      leftOutEndpointKeys: new Set<string>(),
      reservedTypeNames: source.reservedTypeNames,
      generatedTargets: source.extensionScanTargets.generatedTargets,
      querySettings: this.parts.parameterSerialisationService.resolveQuerySettings(source.config),
      clientAuthHeaderNamesByEndpoint:
        this.parts.securitySchemeSourceService.mapClientAuthHeaderNames(
          endpoints,
          isSwitchOn(EditionSwitch.perEndpointSecurity),
          declarationContext,
        ),
    };
  }

  /**
   * Reads `multipart_settings` (F15 contracts 3 and 4, M2-Q21, M2-Q44): its `array_format`, else
   * `brackets`, TypeScript's documented default.
   */
  private readMultipartSettings(context: IModelDeclarationContext): IMultipartSettingsModel {
    const configured = context.config.multipart_settings?.array_format;
    return {
      arrayFormat:
        Object.values(ArrayFormat).find((format) => format === configured) ?? ArrayFormat.brackets,
    };
  }

  /** Reads `constants.package` in config order. */
  private buildPackageConstants(context: IModelDeclarationContext): IPackageConstantModel[] {
    return context.keyOrder.listChildNames(['constants', 'package']).flatMap((name) => {
      const value = context.config.constants?.package?.[name];
      return value === undefined ? [] : [{ name, value }];
    });
  }

  /**
   * Reports every `unspecified_endpoints` entry and every other endpoint no method is bound to, and
   * stops the run when no endpoint is bound (§9 of
   * the M1 design: `NoHTTPMethodFound` means no endpoints are configured, and the SDK model raises
   * it). A websocket or webhook-unwrap method that was built counts as a bound endpoint (OD-17,
   * UNCONFIRMED); one left out does not, so an SDK with nothing to generate still stops. The
   * endpoint of an `http` method left out after a finding at its spec (`leftOutEndpointKeys`) is
   * neither counted nor reported as not configured.
   *
   * @returns how many HTTP endpoints are bound.
   * @throws PipelineStoppedException carrying the `NoHTTPMethodFound` Fatal.
   */
  private countConfiguredEndpoints(
    endpoints: readonly IEndpoint[],
    boundEndpointKeys: ReadonlySet<string>,
    tree: IResourceTree,
    context: ISdkModelBuildContext,
  ): number {
    const { endpointAccountingService } = this.parts;
    const excludedKeys = endpointAccountingService.reportUnspecified(context, boundEndpointKeys);
    const configuredEndpointCount = endpointAccountingService.reportNotConfigured(
      context.spec,
      endpoints.filter(
        ({ key }) => !excludedKeys.has(key) && !context.leftOutEndpointKeys.has(key),
      ),
      boundEndpointKeys,
      context.collector,
    );
    const hasUnboundMethod =
      this.parts.webSocketMethodService.hasWebSocketMethod(tree.resources) ||
      this.parts.webhookUnwrapMethodService.hasWebhookUnwrapMethod(tree.resources);
    if (configuredEndpointCount > 0 || hasUnboundMethod) {
      return configuredEndpointCount;
    }
    const resourcesLocation = context.configDocument.positions.positionOf('resources');
    const diagnostic = {
      code: 'NoHTTPMethodFound',
      severity: DiagnosticSeverity.fatal,
      message: 'No endpoint is bound to a method in resources, so there is nothing to generate.',
      location: { spec: null, config: resourcesLocation, surface: null },
      target: null,
      fix: "Add a method such as retrieve: 'get /accounts/{id}' to a resource.",
    };
    context.collector.add(diagnostic);
    throw new PipelineStoppedException(diagnostic);
  }

  /**
   * Builds the client model, with the edition switches it reads: per-endpoint security (F11 target
   * contract 5) and the default package manager (F21); and warns when the WebSocket dependencies
   * are required with no websocket method (F14, MB-6).
   */
  private buildClientModel(
    source: ISdkModelSource,
    context: ISdkModelBuildContext,
    tree: IResourceTree,
  ): IClientModel {
    const isSwitchOn = (editionSwitch: EditionSwitch, target: string | null = null): boolean =>
      this.parts.editionService.isSwitchOn(editionSwitch, source.editions, source.config, target);
    const client = this.parts.clientModelService.buildClient(
      context,
      tree.clientMethods,
      this.parts.resourceTreeService.listMethods(tree.resources, tree.clientMethods),
      {
        isPerEndpointSecurity: isSwitchOn(EditionSwitch.perEndpointSecurity),
        isPnpmDefault: isSwitchOn(EditionSwitch.typescriptPnpm, 'typescript'),
      },
    );
    this.parts.webSocketMethodService.reportUnusedDependencies(client, tree.resources, context);
    return client;
  }

  /**
   * Collects the `"<verb> <path>"` of every endpoint a method is bound to: the client's and every
   * resource's, at any depth. An alias adds its target's endpoint again, which the set keeps once.
   */
  private collectBoundEndpointKeys(
    resources: readonly IResourceModel[],
    methods: readonly IMethodModel[],
  ): Set<string> {
    const keys = new Set<string>();
    for (const method of methods) {
      keys.add(this.parts.endpointAccountingService.toEndpointKey(method.httpMethod, method.path));
    }
    for (const resource of resources) {
      for (const key of this.collectBoundEndpointKeys(resource.subresources, resource.methods)) {
        keys.add(key);
      }
    }
    return keys;
  }
}
