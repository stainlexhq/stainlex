import {
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPropertyModel,
  ModelWireUse,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { IComposedTypeSource } from '@stainlex/writer-kit';

import { toParamFormType } from '../constants/param-form-type.constant.js';
import { mapModelNamespaces } from '../constants/model-namespace.constant.js';
import { reservedTypeNames } from '../constants/reserved-type-names.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/**
 * Decides which declared model a reference names in a position (F7, F21): a model with a
 * `param_model` is written as that params model where a caller sends it, and unchanged where the
 * API returns it.
 *
 * @remarks
 * TypeScript's structural types need no conversion helper to pass a value from one to the other, so
 * none is written. UNCONFIRMED (D38): the config reference describes `param_model` as generating
 * conversion helpers, but no TypeScript SDK that uses it was found (erratum 29-R1, inactive).
 *
 * The swap happens once, at the reference a request position names. A declared model is written as
 * its spec authors it, so a params model's own fields name the models its schema names, whatever
 * their params models are. UNCONFIRMED (D38): whether a params model's fields map their models too.
 *
 * The one thing it keeps is a memo of the scopes and Param forms it built, keyed by the SDK model's
 * models array, so each is built once per SDK model however many methods and files ask for it. Each
 * is a pure function of the models and the written resources the writer records for them
 * (`recordResourceLocations`, which drops a scope built before), so the memo never changes an
 * output. A scope `inspect()` builds before `write()` records them names every model unqualified,
 * which only the written text, not a finding, depends on.
 *
 * A property whose type is a `$ref` carries the referenced model's description (the SDK model's
 * rule), so a swapped reference is documented with the original model's description. UNCONFIRMED
 * (D38): whether Stainless documents it with the params model's description.
 *
 * A declared model used on both sides of the wire (`ModelWireUse.both`) and with no params model
 * is written twice (TS-2, M2-Q40 as changed by OD-6): as itself, and as its Param form
 * (`EveryoneRuleParam`), which a request position names instead. Every scope's `definitions` holds
 * the model without its `writeOnly` fields, as it is declared, and the Param form as a request-only
 * model without the `readOnly` fields, so what reads a resolved name (an `extends`, a required
 * params argument, a test value) reads the fields the declaration writes. A model with a params
 * model keeps it: its params model is its request form.
 */
export class TypePositionService {
  private readonly builtScopes = new WeakMap<
    readonly IModelDefinition[],
    Map<TypePosition, ITypeScope>
  >();

  private readonly builtParamVariants = new WeakMap<
    readonly IModelDefinition[],
    Map<IModelDefinition, IModelDefinition | null>
  >();

  private readonly resourceLocations = new WeakMap<
    readonly IModelDefinition[],
    readonly IResourceLocation[]
  >();

  /**
   * @param typeScriptNamingService - names a both-sided model's Param form.
   */
  constructor(private readonly typeScriptNamingService: TypeScriptNamingService) {}

  /**
   * Builds the scope a type is written in, once per SDK model and position.
   *
   * @param position - where the type is written.
   * @param models - every declared model of the SDK model.
   * @returns the scope.
   */
  buildScope(position: TypePosition, models: readonly IModelDefinition[]): ITypeScope {
    const scopes = this.builtScopes.get(models) ?? new Map<TypePosition, ITypeScope>();
    this.builtScopes.set(models, scopes);
    const memo = scopes.get(position);
    if (memo !== undefined) {
      return memo;
    }
    const modelsByName = new Map(models.map((definition) => [definition.name, definition]));
    const built = {
      position,
      isSharedType: false,
      definitions: new Map(
        [
          ...models.flatMap((definition) => this.buildParamVariant(definition, modelsByName) ?? []),
          ...models.map((definition) => this.toResponseForm(definition, modelsByName)),
        ].map((definition) => [definition.name, definition]),
      ),
      shadowedGlobalNames: new Set(
        reservedTypeNames.filter((name) => models.some((model) => model.name === name)),
      ),
      modelNamespaces: this.mapModelNamespaces(models),
    };
    scopes.set(position, built);
    return built;
  }

  /**
   * Builds the scope a declared model or a shared type is written in: the response scope, marked as
   * one type for both sides of the wire (unconfirmed name).
   *
   * @remarks
   * A fresh object per call, not memoised like `buildScope`'s: it is built once per file, and its
   * `definitions` map is the memoised scope's, so nothing is rebuilt.
   *
   * @param models - every declared model of the SDK model.
   * @returns the scope.
   */
  buildSharedTypeScope(models: readonly IModelDefinition[]): ITypeScope {
    return { ...this.buildScope(TypePosition.response, models), isSharedType: true };
  }

  /**
   * Names a reserved global type as the writer writes it: `Record`, or `globalThis.Record` when a
   * declared model of that name would hide the built-in. Every file is written in the same scope, so
   * a file that declares such a model, and a file that imports it, both name the built-in
   * `globalThis.Record`; the form compiles under TypeScript 5 `strict` (D46, ruling R11).
   *
   * @param name - the global's name, one of the writer's reserved type names.
   * @param scope - where the type is written.
   * @returns the name to write.
   */
  qualifyGlobalName(name: string, scope: ITypeScope): string {
    return scope.shadowedGlobalNames.has(name) ? `globalThis.${name}` : name;
  }

  /**
   * Records the written resources for an SDK model's models, so every scope built for them names a
   * model named like a resource class through its module's namespace (`modelNamespaces`). The writer
   * records them before it writes a file; a scope already built for the models is dropped.
   *
   * @param models - the written SDK model's models.
   * @param locations - every written resource.
   */
  recordResourceLocations(
    models: readonly IModelDefinition[],
    locations: readonly IResourceLocation[],
  ): void {
    this.resourceLocations.set(models, locations);
    this.builtScopes.delete(models);
  }

  /**
   * Names a declared model as a file writes it: `<namespace>.<name>` for a model named like a written
   * resource class that it could clash with (`mapModelNamespaces`), else its name. A Stainless SDK
   * names every shared model through `Shared` (grid-js-sdk-417cbde7
   * `src/resources/beneficial-owners.ts:44`) and a parent's model in a sub-resource's file through the
   * parent's module (H-M7 7); the writer does so only where the bare name could clash.
   *
   * @param name - the model's name as resolved for its position (`resolveModelName`).
   * @param scope - where the name is written.
   * @returns the name to write.
   */
  qualifyModelName(name: string, scope: ITypeScope): string {
    const namespace = scope.modelNamespaces.get(name);
    return namespace === undefined ? name : `${namespace}.${name}`;
  }

  /**
   * Moves a scope to another position, keeping its models.
   *
   * @param scope - the scope.
   * @param position - the new position.
   * @returns the scope at that position.
   */
  changePosition(scope: ITypeScope, position: TypePosition): ITypeScope {
    return { ...scope, position };
  }

  /**
   * Finds the module namespace of each model named like a resource class the writer recorded for
   * these models, which every file names the model through.
   *
   * @param models - the SDK model's models.
   * @returns the namespaces, by model name; none before the writer records the resources.
   */
  mapModelNamespaces(models: readonly IModelDefinition[]): ReadonlyMap<string, string> {
    return mapModelNamespaces(models, this.resourceLocations.get(models) ?? []);
  }

  /**
   * Names the model a reference writes: its params model in a request position when it has one,
   * else its own name.
   *
   * @param name - the referenced model's name.
   * @param scope - where the reference is written.
   * @returns the name to write.
   */
  resolveModelName(name: string, scope: ITypeScope): string {
    const definition = scope.definitions.get(name);
    if (scope.position === TypePosition.response || definition === undefined) {
      return name;
    }
    if (scope.position === TypePosition.request && definition.paramsModelName !== null) {
      return definition.paramsModelName;
    }
    return this.hasParamVariant(definition, scope.definitions)
      ? this.typeScriptNamingService.toParamVariantName(name)
      : name;
  }

  /**
   * Finds the declared model a written type name names: the model itself, or the model whose Param
   * form it is (TS-2), which is declared in the same file.
   *
   * @param name - the written name, for example `Account` or `AccountParam`.
   * @param models - every declared model of the SDK model.
   * @returns the definition, the Param form's under its own name; `undefined` for any other name.
   */
  findModel(name: string, models: readonly IModelDefinition[]): IModelDefinition | undefined {
    return this.buildScope(TypePosition.response, models).definitions.get(name);
  }

  /**
   * Whether a declared model is also written as its Param form, as `toParamVariant` decides it: a
   * model used on both sides of the wire with no params model, or an alias of such a model (OD-64).
   * No type names an alias, so its target's use decides; an alias never targets another alias.
   */
  private hasParamVariant(
    definition: IModelDefinition,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): boolean {
    const target = definition.aliasOf === null ? definition : definitions.get(definition.aliasOf);
    return target?.wireUse === ModelWireUse.both && target.paramsModelName === null;
  }

  /**
   * Builds a declared model's Param form (TS-2, M2-Q40 as changed by OD-6): the model under its
   * Param name, without its `readOnly` fields, used in requests only. The fields keep their types,
   * which a request scope names in their Param forms in turn. Its nested types live in its own
   * namespace, `EveryoneRuleParam.Meta` at every depth, as Cloudflare's SDK writes them, and an
   * alias's Param form aliases its target's, `type AParam = XParam` (OD-64; UNCONFIRMED (D38)
   * against Stainless).
   *
   * @param definition - the declared model.
   * @param models - every declared model of the SDK model, which holds an alias's target.
   * @returns the Param form, or `null` when the model is not used on both sides of the wire, or
   *   has a params model, which is its request form instead.
   */
  toParamVariant(
    definition: IModelDefinition,
    models: readonly IModelDefinition[],
  ): IModelDefinition | null {
    const paramVariants =
      this.builtParamVariants.get(models) ?? new Map<IModelDefinition, IModelDefinition | null>();
    this.builtParamVariants.set(models, paramVariants);
    const memo = paramVariants.get(definition);
    if (memo !== undefined) {
      return memo;
    }
    const built = this.buildParamVariant(
      definition,
      this.buildScope(TypePosition.response, models).definitions,
    );
    paramVariants.set(definition, built);
    return built;
  }

  /**
   * Lists the names a declared model is written under: its own, then its Param form's when it has
   * one (TS-2), as its file declares them and an index re-exports them.
   *
   * @param definition - the declared model.
   * @param models - every declared model of the SDK model.
   * @returns one or two names.
   */
  listTypeNames(definition: IModelDefinition, models: readonly IModelDefinition[]): string[] {
    const paramVariant = this.toParamVariant(definition, models);
    return paramVariant === null ? [definition.name] : [definition.name, paramVariant.name];
  }

  /** Builds a declared model's Param form, as `toParamVariant` describes, reading `definitions`. */
  private buildParamVariant(
    definition: IModelDefinition,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IModelDefinition | null {
    if (!this.hasParamVariant(definition, definitions)) {
      return null;
    }
    const { name, aliasOf, additionalProperties, nonObjectType } = definition;
    const paramName = this.typeScriptNamingService.toParamVariantName(name);
    const toParamForm = (type: TypeReference): TypeReference =>
      toParamFormType(type, name, paramName);
    return {
      ...definition,
      name: paramName,
      aliasOf: aliasOf === null ? null : this.typeScriptNamingService.toParamVariantName(aliasOf),
      properties: definition.properties
        .filter(({ isReadOnly }) => !isReadOnly)
        .map((property) => ({ ...property, type: toParamForm(property.type) })),
      additionalProperties:
        additionalProperties === null ? null : toParamForm(additionalProperties),
      unmergedTypes: definition.unmergedTypes.map(toParamForm),
      nonObjectType: nonObjectType === null ? null : toParamForm(nonObjectType),
      wireUse: ModelWireUse.request,
    };
  }

  /**
   * Reads a declared model as its declaration writes it: a model used on both sides of the wire
   * without its `writeOnly` fields, which only its Param form holds; any other model unchanged.
   */
  private toResponseForm(
    definition: IModelDefinition,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IModelDefinition {
    return this.hasParamVariant(definition, definitions)
      ? {
          ...definition,
          properties: definition.properties.filter(({ isWriteOnly }) => !isWriteOnly),
        }
      : definition;
  }

  /**
   * Whether a property is written in a scope: a type for one side of the wire leaves out the
   * other side's fields, `readOnly` ones from a request and `writeOnly` ones from a response (F19;
   * OD-6); a shared type keeps both, written optional.
   *
   * @param property - the property.
   * @param scope - where it is written.
   * @returns `true` when the property is written.
   */
  isPropertyWritten(property: IPropertyModel, scope: ITypeScope): boolean {
    if (scope.isSharedType) {
      return true;
    }
    return scope.position === TypePosition.response ? !property.isWriteOnly : !property.isReadOnly;
  }

  /**
   * Builds the scope a declared model's own fields are written in, as its declaration writes them
   * (`buildDeclarationScope`), when a request position names it: the request-model scope for a
   * both-sided model's Param form and for a model used in requests only (OD-58.1, review M-1), else
   * the response scope (the model as its spec authors it).
   *
   * @param name - the referenced model's name, before `resolveModelName`.
   * @param scope - where the reference is written.
   * @returns the scope of the model's fields.
   */
  resolveFieldScope(name: string, scope: ITypeScope): ITypeScope {
    const definition = scope.definitions.get(name);
    if (scope.position === TypePosition.response || definition === undefined) {
      return this.changePosition(scope, TypePosition.response);
    }
    const isRequestForm =
      this.hasParamVariant(definition, scope.definitions) || this.isRequestOnly(definition);
    return this.changePosition(
      scope,
      isRequestForm ? TypePosition.requestModel : TypePosition.response,
    );
  }

  /**
   * Builds the scope a declared model is declared in: a both-sided model in the response scope (its
   * Param form is declared in the non-shared request-model scope, so a `param_model` inside it is
   * not swapped, as Task 108's walk counts it; review M-1), a model used in requests only in the shared
   * request-model scope, whose fields name both-sided models' Param forms (OD-58), and any other in
   * the shared response scope. Both shared scopes write `readOnly` and `writeOnly` fields optional
   * (protocol task 51).
   *
   * @param definition - the declared model.
   * @param models - every declared model of the SDK model.
   * @returns the scope.
   */
  buildDeclarationScope(
    definition: IModelDefinition,
    models: readonly IModelDefinition[],
  ): ITypeScope {
    const responseScope = this.buildScope(TypePosition.response, models);
    if (this.hasParamVariant(definition, responseScope.definitions)) {
      return responseScope;
    }
    return this.isRequestOnly(definition)
      ? { ...this.buildScope(TypePosition.requestModel, models), isSharedType: true }
      : this.buildSharedTypeScope(models);
  }

  /** Whether a declared model is used in requests only and is its own request form. */
  private isRequestOnly(definition: IModelDefinition): boolean {
    return definition.wireUse === ModelWireUse.request && definition.paramsModelName === null;
  }

  /**
   * Names the models a composition writes: each composed model, or its params model in a request
   * position.
   *
   * @param composedModels - the composed models, in `allOf` order.
   * @param scope - where the composition is written.
   * @returns the references to write, in the same order.
   */
  resolveComposedModels(
    composedModels: readonly IModelTypeReference[],
    scope: ITypeScope,
  ): IModelTypeReference[] {
    return composedModels.map((reference) => ({
      ...reference,
      name: this.resolveModelName(reference.name, scope),
    }));
  }

  /**
   * Lists the declared models a type reference uses as written in a position, so the file using it
   * can import them.
   *
   * @param reference - the type to search.
   * @param scope - where the type is written.
   * @returns the model names, in the order they appear, possibly repeated.
   */
  listModelNames(reference: TypeReference, scope: ITypeScope): string[] {
    switch (reference.kind) {
      case TypeReferenceKind.primitive:
        return [];
      case TypeReferenceKind.model:
        return [this.resolveModelName(reference.name, scope)];
      case TypeReferenceKind.array:
        return this.listModelNames(reference.items, scope);
      case TypeReferenceKind.object:
        return this.listObjectModelNames(reference, scope);
      case TypeReferenceKind.union:
        return reference.variants.flatMap((variant) => this.listModelNames(variant.type, scope));
      case TypeReferenceKind.enum:
      case TypeReferenceKind.constant:
        return [];
    }
  }

  /**
   * Lists the models the properties of an object's composed models use, when the object has extra
   * properties: its index signature is widened over them, so the file writing it names them.
   *
   * @param source - the object, or the model.
   * @param scope - where the object is written; the composed models' properties are written as
   *   their spec authors them.
   * @returns the model names, possibly repeated; none when the object has no extra properties.
   */
  listInheritedPropertyModelNames(
    source: Pick<IComposedTypeSource, 'additionalProperties' | 'composedModels'>,
    scope: ITypeScope,
  ): string[] {
    if (source.additionalProperties === null) {
      return [];
    }
    const composedNames = this.resolveComposedModels(source.composedModels, scope).map(
      ({ name }) => name,
    );
    return this.listModelPropertyNames(
      composedNames,
      this.changePosition(scope, TypePosition.response),
      new Set(),
    );
  }

  /**
   * Lists the models the properties of some declared models use, through the models they alias or
   * compose; a model met twice, or on a cycle, counts once.
   */
  private listModelPropertyNames(
    names: readonly string[],
    modelScope: ITypeScope,
    visited: Set<string>,
  ): string[] {
    return names.flatMap((name) => {
      const definition = modelScope.definitions.get(name);
      if (definition === undefined || visited.has(name)) {
        return [];
      }
      visited.add(name);
      if (definition.aliasOf !== null) {
        return this.listModelPropertyNames([definition.aliasOf], modelScope, visited);
      }
      return [
        ...this.listModelPropertyNames(
          definition.composedModels.map((composed) => composed.name),
          modelScope,
          visited,
        ),
        ...definition.properties.flatMap((property) =>
          this.listModelNames(property.type, modelScope),
        ),
      ];
    });
  }

  /**
   * Lists the declared models an inline object uses: those it composes, those its unmerged parts
   * use, then its properties' and its extra properties'.
   */
  private listObjectModelNames(reference: IObjectTypeReference, scope: ITypeScope): string[] {
    return [
      ...this.resolveComposedModels(reference.composedModels, scope).map(({ name }) => name),
      ...this.listInheritedPropertyModelNames(reference, scope),
      ...this.listQualifiedNestedRootNames(reference, scope),
      ...reference.unmergedTypes.flatMap((type) => this.listModelNames(type, scope)),
      ...reference.properties.flatMap((property) => this.listModelNames(property.type, scope)),
      ...(reference.additionalProperties === null
        ? []
        : this.listModelNames(reference.additionalProperties, scope)),
    ];
  }

  /**
   * Lists the root of an object's nested name when the root is a model written through its
   * module's namespace (`Order` for `Shared.Order.Meta`), so the file writing it imports that namespace.
   */
  private listQualifiedNestedRootNames(
    reference: IObjectTypeReference,
    scope: ITypeScope,
  ): string[] {
    const [rootName] = reference.nestedName?.parentNames ?? [];
    return rootName !== undefined && scope.modelNamespaces.has(rootName) ? [rootName] : [];
  }
}
