import {
  clientResourceName,
  type IDeprecationModel,
  type IMethodModel,
  type IModelDefinition,
  type ISdkModel,
  sharedResourceName,
} from '@stainlex/sdk-model';
import type {
  ISdkJsonMethod,
  ISdkJsonModel,
  ISdkJsonResource,
  ISdkJsonSecurityRequirement,
} from '@stainlex/writer-kit';

import { toErrorDeclarationPath } from '../constants/error-declaration-path.constant.js';
import { toSdkJsonTitle } from '../constants/sdk-json-title.constant.js';
import type { ISdkJsonCollectedNodes } from '../interfaces/i-sdk-json-collected-nodes.js';
import type { ISdkJsonResourceContent } from '../interfaces/i-sdk-json-resource-content.js';
import type { ISdkJsonResourceTree } from '../interfaces/i-sdk-json-resource-tree.js';
import type { StainlessPathService } from './stainless-path.service.js';

/** What a resource with nothing of its own holds: `$shared`'s content. */
const noContent: ISdkJsonResourceContent = { methods: [], subresources: [] };

/**
 * Builds SDKJSON's `resources` from the SDK model (F45, D172; appendix 2 §B), and lists the methods
 * and models it holds, in the same order, for the maps keyed by their paths.
 *
 * @remarks
 * - **Order.** `$client` first when it has a documented method or a model, then the resources in model order,
 *   each one's methods, models and sub-resources in model order, then `$shared` when a model is
 *   shared (docs-ui reads `spec.resources['$shared']`, docs-platform
 *   `packages/docs-ui/src/spec.ts:133@5ae2b1f`). Objects keep insertion order, and no name is
 *   integer-like, so serializing keeps it (P3).
 * - **Documented only.** A `document: false` resource or method is left out, as no docs page or
 *   snippet shows it. A method with `mcp: false` stays (U-3).
 * - **Fields.** UNCONFIRMED where the field comments say so; written fresh from the consumers.
 */
export class SdkJsonResourceService {
  /**
   * @param stainlessPathService - writes each node's path.
   */
  constructor(private readonly stainlessPathService: StainlessPathService) {}

  /**
   * Builds the resource tree.
   *
   * @param model - the SDK model.
   * @returns the resources, and their documented methods and models, flat, in the same order.
   */
  buildTree(model: ISdkModel): ISdkJsonResourceTree {
    const collected: ISdkJsonCollectedNodes = { methods: [], models: [] };
    const resources: Record<string, ISdkJsonResource> = {};
    const clientContent = { methods: model.client.methods, subresources: [] };
    const hasClientNode =
      model.client.methods.some(({ isDocumented }) => isDocumented) ||
      model.models.some((definition) => this.isDeclaredAt(definition, []));
    if (hasClientNode) {
      resources[clientResourceName] = this.buildResource(model, [], clientContent, collected);
    }
    for (const resource of model.resources) {
      if (resource.isDocumented) {
        resources[resource.name] = this.buildResource(model, [resource.name], resource, collected);
      }
    }
    const sharedPath = [sharedResourceName];
    if (model.models.some((definition) => this.isDeclaredAt(definition, sharedPath))) {
      resources[sharedResourceName] = this.buildResource(model, sharedPath, noContent, collected);
    }
    return { resources, methods: collected.methods, models: collected.models };
  }

  /**
   * Builds one resource and, recursively, its documented sub-resources.
   *
   * @param resourcePath - the resource names from the client down; empty for `$client`.
   */
  private buildResource(
    model: ISdkModel,
    resourcePath: readonly string[],
    content: ISdkJsonResourceContent,
    collected: ISdkJsonCollectedNodes,
  ): ISdkJsonResource {
    const name = resourcePath.at(-1) ?? clientResourceName;
    const configRef = this.toResourceConfigRef(resourcePath);
    const methods: Record<string, ISdkJsonMethod> = {};
    for (const method of content.methods.filter(({ isDocumented }) => isDocumented)) {
      const written = this.buildMethod(method, resourcePath, configRef);
      methods[method.name] = written;
      collected.methods.push({
        located: { resourcePath, method },
        stainlessPath: written.stainlessPath,
      });
    }
    return {
      kind: 'resource',
      name,
      title: toSdkJsonTitle(name),
      stainlessPath: this.stainlessPathService.toResourcePath(resourcePath),
      configRef,
      methods,
      models: this.buildModels(model, resourcePath, collected),
      subresources: this.buildSubresources(model, resourcePath, content, collected),
    };
  }

  /** Builds the models declared at exactly this resource, in model order. */
  private buildModels(
    model: ISdkModel,
    resourcePath: readonly string[],
    collected: ISdkJsonCollectedNodes,
  ): Record<string, ISdkJsonModel> {
    const models: Record<string, ISdkJsonModel> = {};
    for (const definition of model.models) {
      if (this.isDeclaredAt(definition, resourcePath)) {
        const written = this.buildModel(definition, resourcePath);
        models[written.name] = written;
        collected.models.push({ definition, stainlessPath: written.stainlessPath });
      }
    }
    return models;
  }

  /**
   * Builds a resource's documented sub-resources.
   *
   * @returns them keyed by name; `{}` when it has none, as docs-ui reads the key unguarded
   *   (`isResourceEmpty`, docs-platform `packages/docs-ui/src/utils.ts:34-39@5ae2b1f`).
   */
  private buildSubresources(
    model: ISdkModel,
    resourcePath: readonly string[],
    content: ISdkJsonResourceContent,
    collected: ISdkJsonCollectedNodes,
  ): Record<string, ISdkJsonResource> {
    const documented = content.subresources.filter(({ isDocumented }) => isDocumented);
    const subresources: Record<string, ISdkJsonResource> = {};
    for (const subresource of documented) {
      const path = [...resourcePath, subresource.name];
      subresources[subresource.name] = this.buildResource(model, path, subresource, collected);
    }
    return subresources;
  }

  /**
   * Builds one method.
   *
   * @param resourceConfigRef - the config key path of its resource, for a method that has none.
   */
  private buildMethod(
    method: IMethodModel,
    resourcePath: readonly string[],
    resourceConfigRef: string,
  ): ISdkJsonMethod {
    return {
      kind: 'http_method',
      name: method.name,
      title: method.summary ?? method.name,
      stainlessPath: this.stainlessPathService.toMethodPath(resourcePath, method.name),
      configRef: method.configKeyPath ?? `${resourceConfigRef}.methods.${method.name}`,
      oasRef: method.specPointer,
      httpMethod: method.httpMethod,
      endpoint: `${method.httpMethod} ${method.path}`,
      summary: method.summary,
      description: method.description,
      deprecated: this.toDeprecated(method.deprecation),
      security: this.listSecurity(method),
      errorResponses: method.errorResponses.map(
        ({ status, mediaType, description, schemaPointer }) => ({
          status,
          mediaType,
          description,
          declaration: schemaPointer === null ? null : toErrorDeclarationPath(schemaPointer),
        }),
      ),
    };
  }

  /** Builds one model, named by its config key, else its type name. */
  private buildModel(definition: IModelDefinition, resourcePath: readonly string[]): ISdkJsonModel {
    const name = definition.configKeyPath?.split('.').at(-1) ?? definition.name;
    return {
      kind: 'model',
      name,
      title: definition.name,
      stainlessPath: this.stainlessPathService.toModelPath(resourcePath, name),
      isImplicit: definition.configKeyPath === null,
      oasRef: definition.specPointer ?? '',
    };
  }

  /**
   * Gives a method's `deprecated`: its message, `true` for a deprecation without one, `false` when
   * it is not deprecated for every language (a per-language map without `default`).
   */
  private toDeprecated(deprecation: IDeprecationModel | null): string | boolean {
    const message = deprecation?.defaultMessage ?? null;
    if (message === null) {
      return false;
    }
    return message === '' ? true : message;
  }

  /** Lists the schemes a method's security alternatives ask for, in order, each scheme once (U-7). */
  private listSecurity(method: IMethodModel): ISdkJsonSecurityRequirement[] {
    const requirements: ISdkJsonSecurityRequirement[] = [];
    for (const { schemeName, scopes } of method.securityAlternatives.flat()) {
      if (!requirements.some(({ scheme }) => scheme === schemeName)) {
        requirements.push({ scheme: schemeName, scopes });
      }
    }
    return requirements;
  }

  /**
   * Whether a model is declared at exactly this resource; the client's resource (an empty path) is
   * `$client`, as the config declares its models.
   */
  private isDeclaredAt(definition: IModelDefinition, resourcePath: readonly string[]): boolean {
    const names = resourcePath.length === 0 ? [clientResourceName] : resourcePath;
    return definition.resourcePath.join('.') === names.join('.');
  }

  /** Writes a resource's config key path, such as `resources.accounts.subresources.cards` (U-9). */
  private toResourceConfigRef(resourcePath: readonly string[]): string {
    const names = resourcePath.length === 0 ? [clientResourceName] : resourcePath;
    return `resources.${names.join('.subresources.')}`;
  }
}
