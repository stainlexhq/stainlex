import type { IMethodConfig } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnosticLocation } from '@stainlex/diagnostics';

import {
  aliasMethodType,
  httpMethodType,
  webhookUnwrapMethodType,
  webSocketMethodType,
} from '../constants/method-type.constant.js';
import { clientResourceName } from '../constants/reserved-resource-names.constant.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodDeclaration } from '../interfaces/i-method-declaration.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IResourceMappingParts } from '../interfaces/i-resource-mapping-parts.js';
import type { IResourceMethods } from '../interfaces/i-resource-methods.js';
import type { IResourceScope } from '../interfaces/i-resource-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { IWebhookUnwrapMethodModel } from '../interfaces/i-webhook-unwrap-method-model.js';

/**
 * Maps one resource's configured methods onto the spec's endpoints (F6).
 *
 * @remarks
 * - A method is the shorthand `"<verb> <path>"` or an object. An object's `type` defaults to `http`,
 *   which binds its `endpoint`; an `http` object without one is `Endpoint/NotHttp` (UNCONFIRMED, D38:
 *   F6 says only that `endpoint` is needed).
 * - A `websocket` method (F14) is mapped by `WebSocketMethodService`, beside the bound methods.
 * - A `webhook_unwrap` method (F17) is mapped by `WebhookUnwrapMethodService`, beside the bound
 *   methods; under `$client`, whose client model has no place for one, it is
 *   `Config/NotYetHonoured` (Error) and left out, so no target writes a method it cannot.
 * - An `alias` method (`to`) is resolved after every other method, by `AliasMethodMappingService`.
 * - `to` on an `http` method can never apply: `Config/KeyNotApplicable` (Error, D49); nor can a
 *   websocket key, and its `description` and `summary` are not honoured yet (MB-13).
 * - Each method's own `skip`, `only`, `deprecated` and `document` are read here; its excluded targets
 *   include its resource's.
 * - The resource's MCP exposure is resolved from its own `mcp` and its ancestors' (`false` and the
 *   tags inherit), and each `http` or `alias` method's from its own `mcp` over it, with `tool_name`
 *   and `description` (F31, D171, M8 task 708). The keys stay `Config/NotYetHonoured` until M9.
 * - The methods operations declare with `x-stainless-method` (F8) follow the configured ones, in
 *   spec order, bound as an `http` method is; their findings are located at the annotation.
 */
export class ResourceMappingService {
  /**
   * @param parts - the key-path, binding, endpoint, method-config and alias services.
   */
  constructor(private readonly parts: IResourceMappingParts) {}

  /**
   * Maps every method of one resource.
   *
   * @param scope - the resource: its key tokens, config, type prefix and excluded targets.
   * @param context - the build context.
   * @returns the methods that could be bound, in the config's source order, its websocket
   *   method, its webhook-unwrap methods and its MCP exposure.
   */
  mapMethods(scope: IResourceScope, context: ISdkModelBuildContext): IResourceMethods {
    const methods = this.listDeclarations(scope, context);
    const { mcpExposureService } = this.parts;
    const mcp = mcpExposureService.resolveResourceExposure(
      scope.keyTokens,
      context.config.resources,
    );
    const boundMethods = new Map<string, IMethodModel>();
    for (const method of methods) {
      const boundMethod = this.mapNonAliasMethod(scope, method, context);
      if (boundMethod !== null) {
        boundMethods.set(method.name, boundMethod);
      }
    }
    return {
      methods: methods.flatMap((method) => {
        const boundMethod =
          boundMethods.get(method.name) ??
          this.parts.aliasMethodMappingService.mapAliasMethod(scope, method, boundMethods, context);
        if (boundMethod === null) {
          return [];
        }
        return [
          {
            ...this.recordConfigKeyPath(scope, method, boundMethod),
            mcp: mcpExposureService.resolveMethodExposure(method.declaration.mcp, mcp),
          },
        ];
      }),
      webSocketMethod: this.parts.webSocketMethodService.mapWebSocketMethod(
        scope,
        methods,
        context,
      ),
      webhookUnwrapMethods: this.mapWebhookUnwrapMethods(scope, methods, context),
      mcp,
    };
  }

  /**
   * Records the config key a method is declared at, which only a config-declared method has.
   *
   * @returns the method with its `configKeyPath` set, or `null` for one an operation declares.
   */
  private recordConfigKeyPath(
    scope: IResourceScope,
    method: IMethodDeclaration,
    boundMethod: IMethodModel,
  ): IMethodModel {
    const configKeyPath =
      method.annotationPointer === null
        ? this.parts.keyPathService.format([...scope.keyTokens, 'methods', method.name])
        : null;
    return { ...boundMethod, configKeyPath };
  }

  /**
   * Maps the `webhook_unwrap` methods of a resource that is not `$client` (F17).
   *
   * @returns the methods an Error does not leave out, in the config's source order; none for
   *   `$client`, whose webhook-unwrap methods `mapNonAliasMethod` refuses.
   */
  private mapWebhookUnwrapMethods(
    scope: IResourceScope,
    methods: readonly IMethodDeclaration[],
    context: ISdkModelBuildContext,
  ): IWebhookUnwrapMethodModel[] {
    if (scope.keyTokens[1] === clientResourceName) {
      return [];
    }
    return methods
      .filter(({ declaration }) => declaration.type === webhookUnwrapMethodType)
      .flatMap(
        (method) => this.parts.webhookUnwrapMethodService.mapMethod(scope, method, context) ?? [],
      );
  }

  /**
   * Lists a resource's method declarations: the config's in source order, less the dropped ones,
   * then those its operations declare with `x-stainless-method`, in spec order.
   */
  private listDeclarations(
    scope: IResourceScope,
    context: ISdkModelBuildContext,
  ): IMethodDeclaration[] {
    const resourcePath = this.parts.keyPathService.format(scope.keyTokens);
    const configMethods = context.keyOrder
      .listChildNames([...scope.keyTokens, 'methods'])
      .filter((methodName) => !scope.droppedMethodNames.includes(methodName))
      .map((name) => ({
        resourceKeyTokens: scope.keyTokens,
        name,
        declaration: this.parts.methodConfigReadService.readDeclaration(scope, name),
        location: this.parts.keyPathService.locateConfigKey(context.configDocument, [
          ...scope.keyTokens,
          'methods',
          name,
        ]),
        annotationPointer: null,
      }));
    const specMethods = context.specMethodDeclarations.filter(
      ({ resourceKeyTokens }) =>
        this.parts.keyPathService.format(resourceKeyTokens) === resourcePath,
    );
    return [...configMethods, ...specMethods];
  }

  /**
   * Maps one method that is not an alias: binds an `http` method, refuses a `$client`
   * `webhook_unwrap` one, and returns `null` for an alias, which is mapped second, for a
   * `websocket` one, which `WebSocketMethodService` maps, and for any other `webhook_unwrap` one,
   * which `WebhookUnwrapMethodService` maps.
   */
  private mapNonAliasMethod(
    scope: IResourceScope,
    method: IMethodDeclaration,
    context: ISdkModelBuildContext,
  ): IMethodModel | null {
    const { declaration, location } = method;
    const methodTokens = [...scope.keyTokens, 'methods', method.name];
    const type = declaration.type ?? httpMethodType;
    if (type === aliasMethodType || type === webSocketMethodType) {
      return null;
    }
    if (type !== httpMethodType) {
      this.reportUnhonouredType(scope, type, location, context);
      return null;
    }
    this.reportIgnoredKeys(methodTokens, declaration, context);
    const endpoint = this.resolveEndpoint(declaration, location, context);
    if (endpoint === null) {
      return null;
    }
    const boundMethod = this.parts.methodBindingService.bindMethod(
      {
        typePrefix: scope.typePrefix,
        methodTokens,
        declaration,
        annotationPointer: method.annotationPointer,
      },
      endpoint,
      context,
    );
    return boundMethod === null ? null : this.applyAttributes(scope, method, boundMethod, context);
  }

  /**
   * Sets a bound method's attributes from its config: its targets, documentation and deprecation,
   * the config's deprecation winning over the operation's.
   */
  private applyAttributes(
    scope: IResourceScope,
    method: IMethodDeclaration,
    boundMethod: IMethodModel,
    context: ISdkModelBuildContext,
  ): IMethodModel {
    const attributes = this.parts.methodConfigReadService.readAttributes(
      scope,
      method.declaration,
      method.location,
      context,
    );
    return {
      ...boundMethod,
      ...attributes,
      deprecation: attributes.deprecation ?? boundMethod.deprecation,
    };
  }

  /**
   * Reports the keys an `http` method cannot apply: `to` and the websocket keys can never apply
   * (`Config/KeyNotApplicable`, D49), and `description` and `summary` are not honoured on it yet.
   */
  private reportIgnoredKeys(
    methodTokens: readonly string[],
    declaration: IMethodConfig,
    context: ISdkModelBuildContext,
  ): void {
    const { methodConfigReadService } = this.parts;
    methodConfigReadService.reportIgnoredKey(
      [...methodTokens, 'to'],
      declaration.to === undefined
        ? null
        : {
            code: 'Config/KeyNotApplicable',
            problem: 'an http method is not an alias, so to does not apply',
          },
      context,
    );
    methodConfigReadService.reportForeignVariantKeys(
      methodTokens,
      declaration,
      httpMethodType,
      context,
    );
  }

  /**
   * Resolves an `http` method's endpoint, reporting a missing or unbindable one.
   *
   * @returns the endpoint, or `null` with one finding.
   */
  private resolveEndpoint(
    declaration: IMethodConfig,
    location: IDiagnosticLocation,
    context: ISdkModelBuildContext,
  ): IEndpoint | null {
    if (declaration.endpoint !== undefined) {
      return this.parts.endpointAccountingService.resolveEndpoint(
        declaration.endpoint,
        location,
        context.endpointsByKey,
        context.collector,
      );
    }
    context.collector.add({
      code: 'Endpoint/NotHttp',
      severity: DiagnosticSeverity.error,
      message: `${location.config?.keyPath ?? 'The method'} is an http method with no endpoint, so it is not generated.`,
      location,
      target: null,
      fix: "Add endpoint: '<verb> <path>'.",
    });
    return null;
  }

  /**
   * Reports a `webhook_unwrap` (F17) method under `$client`, which is not generated yet; any other
   * is mapped by `WebhookUnwrapMethodService`.
   */
  private reportUnhonouredType(
    scope: IResourceScope,
    type: string,
    location: IDiagnosticLocation,
    context: ISdkModelBuildContext,
  ): void {
    if (scope.keyTokens[1] !== clientResourceName) {
      return;
    }
    context.collector.add({
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message: `${location.config?.keyPath ?? 'The method'} is a ${type} method, which is not honoured yet under $client, so it is not generated.`,
      location,
      target: null,
      fix: null,
      detail: 'Owner: F17.',
    });
  }
}
