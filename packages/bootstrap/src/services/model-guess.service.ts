import type { IOpenApiDocument, IOpenApiOperation } from '@stainlex/openapi';
import {
  type ICasingModel,
  type ModelNamingService,
  defaultInitialisms,
  toPropertySnakeName,
} from '@stainlex/sdk-model';

import { ModelSelectionSource } from '../enums/model-selection-source.enum.js';
import type { IGuessedModel } from '../interfaces/i-guessed-model.js';
import type { IMethodGuess } from '../interfaces/i-method-guess.js';
import type { IModelContext } from '../interfaces/i-model-context.js';
import type { IModelGuess } from '../interfaces/i-model-guess.js';
import type { IModelPlacement } from '../interfaces/i-model-placement.js';
import type { IModelResource } from '../interfaces/i-model-resource.js';
import type { IModelSelection } from '../interfaces/i-model-selection.js';
import type { IModelUsage } from '../interfaces/i-model-usage.js';
import type { INamedMethod } from '../interfaces/i-named-method.js';
import type { INamedResource } from '../interfaces/i-named-resource.js';
import type { ResponseSchemaService } from './response-schema.service.js';
import type { SchemaReferenceService } from './schema-reference.service.js';
import type { SpecWalkService } from './spec-walk.service.js';

/** How many JSON-pointer locations make a component schema a model on its own (F9, S15: "3+ uses"). */
const repeatedReferenceThreshold = 3;

/** The casing `init` names resource classes with: no `custom_casings` exist before the config does. */
const initCasing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };

/** What a model's name gets added when an enabled target's SDK already uses it (stainlex choice). */
const takenNameSuffix = '_model';

/** The dotted path of the `$shared` pseudo-resource, whose class family is the top level's. */
const sharedPath = '$shared';

/**
 * Chooses the models `init` proposes (F9 "Models").
 */
export class ModelGuessService {
  public constructor(
    private readonly specWalkService: SpecWalkService,
    private readonly schemaReferenceService: SchemaReferenceService,
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly modelNamingService: ModelNamingService,
  ) {}

  /**
   * Declares a model for the component schema each resource's `retrieve` (else `create`) response
   * `$ref`s, and for every component schema referenced from three or more JSON-pointer locations. A
   * model two or more resources use, or no resource uses directly, goes to `$shared`, and so does every
   * model a `$shared` model uses, directly or through other components: `Model/SharedUsesUnshared`
   * refuses a `$shared` model that uses a model of a resource. A component schema nothing declares is
   * left to `Model/Recommended`, which F7's pass raises, so `init` raises nothing itself and an inline
   * schema gets no model.
   *
   * Everything beyond F9's text is stainlex's own choice, not Stainless behaviour (F9 note,
   * 2026-11-11):
   * - A location is one `$ref` in `paths` (path-level parameters included) or in `components`
   *   (schemas, parameters, request bodies, responses), counted on the typed document. A schema's
   *   `$ref` to itself is not a location, and webhooks are not counted.
   * - A resource uses a component when one of its own operations references it directly; a nested
   *   resource is a different resource from its parent. A repeated component no resource uses goes to
   *   `$shared`, because no single resource owns it.
   * - The item schema is the first three-digit `2xx` response (code-point order), `application/json`
   *   first else the first media type in code-point order, whose schema is a direct `$ref`; a local
   *   `components.responses` `$ref` response is followed one level. `retrieve` wins; `create` is read only when `retrieve` gave none.
   * - A model is named by the snake_cased component name; of two components that snake to the same
   *   name in one scope, the first in component-name order keeps it and the other is left undeclared.
   * - A name an enabled target's SDK declares itself, such as Go's `Error`, gets `_model` added, and a number
   *   when another component has that name.
   *
   * @param document - the typed spec the OpenAPI loader returned.
   * @param methods - the resource tree with its methods named.
   * @param isModelNameFree - whether every enabled target can declare a model of a class name (the
   *   writers' `ILanguageProfile.isModelNameFree`, combined by the caller); by default each can.
   * @returns the models per resource and the shared models. Two runs over the same spec give the same
   *   result: components are visited in code-point order.
   */
  public guessModels(
    document: IOpenApiDocument,
    methods: IMethodGuess,
    isModelNameFree: (className: string) => boolean = () => true,
  ): IModelGuess {
    const schemas = this.specWalkService.listSchemas(document);
    const componentNames = schemas.map(({ name }) => name);
    const usage: IModelUsage = {
      resourcePathsByComponent: new Map(),
      selectionByComponent: new Map(),
    };
    const context: IModelContext = {
      knownSchemas: new Set(componentNames),
      componentModelNames: new Set(componentNames.map(toPropertySnakeName)),
      componentResponses: document.components?.responses ?? {},
      classNamesByFamily: this.listClassNames(methods.resources, '', new Map()),
      isModelNameFree,
    };
    this.collectUsage(methods.resources, '', context, usage);
    const referenceCounts = this.countReferences(document);
    const models = componentNames.flatMap((componentName) => {
      const source = this.resolveSource(componentName, referenceCounts, usage);
      return source === null ? [] : [this.toModel(componentName, source, context)];
    });
    const { shared } = this.placeModels(models, usage.resourcePathsByComponent, context);
    const usedByShared = this.schemaReferenceService.listUsedComponents(
      shared.map(({ componentName }) => componentName),
      schemas,
    );
    const ownedPaths = new Map(
      [...usage.resourcePathsByComponent].filter(([name]) => !usedByShared.has(name)),
    );
    const placement = this.placeModels(models, ownedPaths, context);
    return {
      resources: methods.resources.map((resource) =>
        this.toModelResource(resource, '', placement.modelsByResourcePath),
      ),
      shared: placement.shared,
    };
  }

  /** Records, for every resource at any depth, the components it uses and the one it selects. */
  private collectUsage(
    resources: INamedResource[],
    parentPath: string,
    context: IModelContext,
    usage: IModelUsage,
  ): void {
    for (const resource of resources) {
      const resourcePath = this.joinPath(parentPath, resource.name);
      const selection = this.selectItemModel(resource.methods, context);
      const used = resource.methods
        .flatMap(({ operation }) =>
          this.schemaReferenceService.listOperationReferences(operation.operation),
        )
        .filter((componentName) => context.knownSchemas.has(componentName));
      const selected = selection === null ? [] : [selection.componentName];
      for (const componentName of [...used, ...selected]) {
        const resourcePaths = usage.resourcePathsByComponent.get(componentName) ?? new Set();
        usage.resourcePathsByComponent.set(componentName, resourcePaths.add(resourcePath));
      }
      if (selection !== null && !usage.selectionByComponent.has(selection.componentName)) {
        usage.selectionByComponent.set(selection.componentName, selection.source);
      }
      this.collectUsage(resource.subresources, resourcePath, context, usage);
    }
  }

  /** The component the resource's `retrieve` response names, else its `create` response's. */
  private selectItemModel(methods: INamedMethod[], context: IModelContext): IModelSelection | null {
    const fromRetrieve = this.resolveItemComponent(methods, 'retrieve', context);
    if (fromRetrieve !== null) {
      return { componentName: fromRetrieve, source: ModelSelectionSource.retrieveResponse };
    }
    const fromCreate = this.resolveItemComponent(methods, 'create', context);
    return fromCreate === null
      ? null
      : { componentName: fromCreate, source: ModelSelectionSource.createResponse };
  }

  /** The known component the named method's success response `$ref`s, or `null`. */
  private resolveItemComponent(
    methods: INamedMethod[],
    methodName: string,
    context: IModelContext,
  ): string | null {
    const method = methods.find(({ name }) => name === methodName);
    const componentName = method
      ? this.readItemReference(method.operation.operation, context)
      : null;
    return componentName !== null && context.knownSchemas.has(componentName) ? componentName : null;
  }

  /** The component name of the first success response whose chosen media type has a `$ref` schema. */
  private readItemReference(operation: IOpenApiOperation, context: IModelContext): string | null {
    const schemas = this.responseSchemaService.listSuccessSchemas(
      operation,
      context.componentResponses,
    );
    for (const { $ref: reference } of schemas) {
      const componentName =
        reference === undefined ? null : this.schemaReferenceService.parseComponentName(reference);
      if (componentName !== null) {
        return componentName;
      }
    }
    return null;
  }

  /** Counts the `$ref` locations of every component, from `paths` and from the other components. */
  private countReferences(document: IOpenApiDocument): Map<string, number> {
    const fromPaths = Object.values(document.paths ?? {}).flatMap((pathItem) =>
      this.schemaReferenceService.listPathItemReferences(pathItem),
    );
    const fromSchemas = this.specWalkService
      .listSchemas(document)
      .flatMap(({ name, schema }) =>
        this.schemaReferenceService
          .listSchemaReferences(schema)
          .filter((componentName) => componentName !== name),
      );
    const fromComponents = this.schemaReferenceService.listComponentReferences(document.components);
    const counts = new Map<string, number>();
    for (const componentName of [...fromPaths, ...fromSchemas, ...fromComponents]) {
      counts.set(componentName, (counts.get(componentName) ?? 0) + 1);
    }
    return counts;
  }

  /** The rule that declares the component, or `null` when none does. A selection wins over a count. */
  private resolveSource(
    componentName: string,
    referenceCounts: ReadonlyMap<string, number>,
    usage: IModelUsage,
  ): ModelSelectionSource | null {
    const selection = usage.selectionByComponent.get(componentName);
    if (selection !== undefined) {
      return selection;
    }
    const isRepeated = (referenceCounts.get(componentName) ?? 0) >= repeatedReferenceThreshold;
    return isRepeated ? ModelSelectionSource.repeatedReference : null;
  }

  /** The model of a component, named after it (`resolveModelName`). */
  private toModel(
    componentName: string,
    source: ModelSelectionSource,
    context: IModelContext,
  ): IGuessedModel {
    return {
      name: this.resolveModelName(toPropertySnakeName(componentName), context),
      componentName,
      reference: `#/components/schemas/${componentName}`,
      source,
    };
  }

  /**
   * A component's own name when every target can declare it; else the name with `_model` added, then
   * `_model_2`, `_model_3`, until no target and no other component has it.
   */
  private resolveModelName(name: string, context: IModelContext): string {
    const isFree = (candidate: string): boolean =>
      context.isModelNameFree(this.modelNamingService.toPascalCase(candidate, initCasing));
    if (isFree(name)) {
      return name;
    }
    const base = `${name}${takenNameSuffix}`;
    let candidate = base;
    for (
      let number = 2;
      context.componentModelNames.has(candidate) || !isFree(candidate);
      number += 1
    ) {
      candidate = `${base}_${String(number)}`;
    }
    return candidate;
  }

  /**
   * Places every model, in the order given. `guessModels` places them twice: only the first placement
   * says which models are shared, and so which others must be shared because those use them.
   */
  private placeModels(
    models: readonly IGuessedModel[],
    resourcePathsByComponent: ReadonlyMap<string, ReadonlySet<string>>,
    context: IModelContext,
  ): IModelPlacement {
    const placement: IModelPlacement = { modelsByResourcePath: new Map(), shared: [] };
    for (const model of models) {
      const resourcePaths = [...(resourcePathsByComponent.get(model.componentName) ?? [])];
      this.placeModel(placement, resourcePaths, model, context);
    }
    return placement;
  }

  /**
   * Puts a model under the resource that owns it: the one resource using it, or the top of the subtree
   * of resources using it (their deepest common ancestor). A model no resource uses, or whose users
   * share no ancestor, goes to `$shared`, and so does one whose name would be that of a resource class
   * in its owner's scope. A model whose name clashes in `$shared` too is left undeclared, so the config
   * `init` writes never makes `Name/Collision` rename it. A scope that already has a model of the same
   * name keeps it.
   */
  private placeModel(
    placement: IModelPlacement,
    resourcePaths: string[],
    model: IGuessedModel,
    context: IModelContext,
  ): void {
    const owner = this.findCommonAncestor(resourcePaths);
    const className = this.modelNamingService.toPascalCase(model.name, initCasing);
    const isOwned = owner !== '' && !this.isClassNameClashing(owner, className, context);
    if (!isOwned && this.isClassNameClashing(sharedPath, className, context)) {
      return;
    }
    const scope = isOwned ? (placement.modelsByResourcePath.get(owner) ?? []) : placement.shared;
    if (scope.some(({ name }) => name === model.name)) {
      return;
    }
    scope.push(model);
    if (isOwned) {
      placement.modelsByResourcePath.set(owner, scope);
    }
  }

  /** The dotted path of the deepest resource every path is, or lies under; `''` when there is none. */
  private findCommonAncestor(resourcePaths: string[]): string {
    const [first, ...rest] = resourcePaths.map((path) => path.split('.'));
    if (first === undefined) {
      return '';
    }
    const isShared = (name: string, depth: number): boolean =>
      rest.every((names) => names[depth] === name);
    const unsharedDepth = first.findIndex((name, depth) => !isShared(name, depth));
    return first.slice(0, unsharedDepth === -1 ? first.length : unsharedDepth).join('.');
  }

  /**
   * Whether a model of this class name, declared under the resource at `ownerPath`, would clash with
   * a resource class, which `Name/Collision` would then rename. This mirrors the SDK model: a class
   * clashes in the parent's family and the owner's own; a top-level resource's model keeps the name of
   * that resource's own class. The SDK model also keeps the name of a model beside a sub-resource class
   * of its resource (H-M7 7); the guess stays clear of that one, so a caller never meets two of a name.
   */
  private isClassNameClashing(
    ownerPath: string,
    className: string,
    context: IModelContext,
  ): boolean {
    const names = ownerPath.split('.');
    const ownerFamily = ownerPath;
    const clashingFamilies = [names.slice(0, -1).join('.'), ownerFamily].filter(
      (family) => context.classNamesByFamily.get(family)?.has(className) === true,
    );
    const ownClassName = this.modelNamingService.toPascalCase(names.at(-1) ?? '', initCasing);
    const isKeptBesideOwnClass = names.length === 1 && ownClassName === className;
    return (
      clashingFamilies.length > 0 &&
      !(isKeptBesideOwnClass && clashingFamilies.every((family) => family !== ownerFamily))
    );
  }

  /** Lists the class name of every resource by family: the dotted path of its parent, `''` at the top. */
  private listClassNames(
    resources: INamedResource[],
    family: string,
    classNames: Map<string, Set<string>>,
  ): Map<string, Set<string>> {
    classNames.set(
      family,
      new Set(resources.map(({ name }) => this.modelNamingService.toPascalCase(name, initCasing))),
    );
    for (const resource of resources) {
      this.listClassNames(resource.subresources, this.joinPath(family, resource.name), classNames);
    }
    return classNames;
  }

  private toModelResource(
    resource: INamedResource,
    parentPath: string,
    modelsByResourcePath: ReadonlyMap<string, IGuessedModel[]>,
  ): IModelResource {
    const resourcePath = this.joinPath(parentPath, resource.name);
    return {
      name: resource.name,
      models: modelsByResourcePath.get(resourcePath) ?? [],
      subresources: resource.subresources.map((subresource) =>
        this.toModelResource(subresource, resourcePath, modelsByResourcePath),
      ),
    };
  }

  /** Joins resource names into the dotted path that keys a resource. */
  private joinPath(parentPath: string, name: string): string {
    return parentPath === '' ? name : `${parentPath}.${name}`;
  }
}
