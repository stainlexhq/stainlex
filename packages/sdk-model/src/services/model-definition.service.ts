import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { ModelWireUse } from '../enums/model-wire-use.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IDeclaredModel } from '../interfaces/i-declared-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IModelTypeReference } from '../interfaces/i-model-type-reference.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { IModelDefinitionParts } from '../interfaces/i-model-definition-parts.js';
import type { INestedNamingScope } from '../interfaces/i-nested-naming-scope.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';

/** The object fields of a declared model whose schema is not an object, or an alias: none. */
const noObjectFields: Pick<
  IObjectTypeReference,
  | 'properties'
  | 'additionalProperties'
  | 'isClosed'
  | 'composedModels'
  | 'unmergedTypes'
  | 'objectConstraints'
> = {
  properties: [],
  additionalProperties: null,
  isClosed: false,
  composedModels: [],
  unmergedTypes: [],
  objectConstraints: null,
};

/**
 * Builds the definitions of the declared models (F7).
 *
 * @remarks
 * A model's fields come from its schema typed as a whole. An alias (`type: alias, to:
 * <resource>.<model>`) and a `param_model` name another declared model by resource and config name;
 * one that names no declared model is `Model/NotFound` (the alias is left out, the link dropped
 * with it). A model whose schema is not an object (a union, an enum, a scalar, a list, or another
 * declared model it collapses to) has no properties and its type in `nonObjectType`; an object,
 * an `x-stainless-empty-object` included, keeps its properties there (none for an empty object).
 */
export class ModelDefinitionService {
  /**
   * @param parts - the services that defining a model uses: the pointer, type-reference, nested-naming,
   *   carried-extension and model-naming services.
   */
  constructor(private readonly parts: IModelDefinitionParts) {}

  /**
   * Builds the definition of each declared model, then reports each `$shared` model that uses a
   * model outside `$shared` (`Model/SharedUsesUnshared`).
   *
   * @param declaredModels - the models `ModelDeclarationService` resolved.
   * @param context - the build context, whose collector receives the finding.
   * @returns the definitions, as `buildModelDefinitions` returns them.
   */
  defineDeclaredModels(
    declaredModels: readonly IDeclaredModel[],
    context: ISdkModelBuildContext,
  ): IModelDefinition[] {
    const definitions = this.buildModelDefinitions(declaredModels, context);
    this.parts.sharedModelClosureService.reportUnsharedUses(
      declaredModels,
      definitions,
      context.collector,
    );
    return definitions;
  }

  /**
   * Builds the definition of each declared model.
   *
   * @param declaredModels - the models `ModelDeclarationService` resolved.
   * @param context - the schema context, whose declared models make one model's use of another a
   *   model reference.
   * @returns one definition per declared model, in the same order, without an alias whose target is
   *   not declared. A model whose schema is not an object (a union, an enum, a scalar) has no
   *   properties and its type in `nonObjectType`.
   */
  buildModelDefinitions(
    declaredModels: readonly IDeclaredModel[],
    context: ISchemaContext,
  ): IModelDefinition[] {
    return declaredModels.flatMap((declaredModel) => {
      const aliasOf = this.resolveLink(
        declaredModel,
        declaredModel.aliasTarget,
        declaredModels,
        context,
      );
      if (declaredModel.aliasTarget !== null && aliasOf === null) {
        return [];
      }
      return [
        {
          ...this.buildFields(declaredModel, context),
          name: declaredModel.name,
          nameBeforeClassRename: declaredModel.nameBeforeClassRename,
          specPointer: declaredModel.reference?.slice('#'.length) ?? null,
          configKeyPath: declaredModel.configKeyPath,
          resourcePath: declaredModel.resourcePath,
          isStandaloneApi: declaredModel.isStandaloneApi,
          description: declaredModel.schema?.description ?? null,
          aliasOf,
          deprecation: declaredModel.deprecation,
          paramsModelName: this.resolveLink(
            declaredModel,
            declaredModel.paramsModelTarget,
            declaredModels,
            context,
          ),
          excludedTargets: declaredModel.excludedTargets,
          isForced: declaredModel.isForced,
          isParamsForced: declaredModel.isParamsForced,
          ...this.readCarriedExtensions(declaredModel, context),
          // Placeholders until `ModelWireUseService.recordWireUse` walks the built methods.
          wireUse: ModelWireUse.response,
          isReachedByMethod: false,
          isReachedByForcedModel: false,
        },
      ];
    });
  }

  /**
   * Builds the definition of each type normalizer V2 shares (F7, D34), after every other type is
   * built.
   *
   * @param context - the schema context, whose `sharedTypes` the build filled; `null` under V1.
   * @returns one definition per shared type, in the order each was first used, under `$shared`.
   *   Building one can share more (a shared schema's own `$ref`s), and those are built too.
   */
  buildSharedModelDefinitions(context: ISchemaContext): IModelDefinition[] {
    const definitions: IModelDefinition[] = [];
    // An array iterator reads the length at each step, so models shared while building are reached.
    for (const sharedModel of context.sharedTypes?.models ?? []) {
      definitions.push(...this.buildModelDefinitions([sharedModel], context));
    }
    return definitions;
  }

  /**
   * Builds a model's fields from its schema typed as a whole: an object's fields, or the type of a
   * schema that is not an object, which a writer must refuse rather than write as an empty model.
   *
   * @remarks
   * A schema that is a lone `allOf` of another model with a `required` beside it is typed as an
   * object composing that model (`ObjectConstraintService.requireProperties`). At a declared model's
   * root it stays the alias D56 writes (`type X = Model`, `| null` when nullable), and the names it
   * requires stay in `objectConstraints.composedRequired` for its test values (D2 N1). A nullable model used only as
   * object properties is declared without `null`, which each property takes instead
   * (`listPropertyOnlyNullableReferences`, parity round 5); any other nullable model keeps its `null`.
   */
  private buildFields(
    declaredModel: IDeclaredModel,
    context: ISchemaContext,
  ): Pick<IModelDefinition, keyof typeof noObjectFields | 'nonObjectType'> {
    if (declaredModel.schema === null || declaredModel.reference === null) {
      return { ...noObjectFields, nonObjectType: null };
    }
    const ownModelPointer = declaredModel.reference.slice('#'.length);
    const builtType = this.parts.typeReferenceService.buildTypeReference(
      declaredModel.schema,
      { ...context, ownModelPointer },
      this.parts.specPointerService.parse(ownModelPointer) ?? [],
    );
    // A model that also covers `deduplicate` entries may be used through them anywhere, so it keeps the
    // form before round 5 (fix round 3).
    const isPropertyOnly =
      declaredModel.duplicateReferences.length === 0 &&
      context.propertyOnlyNullableReferences.has(declaredModel.reference);
    const type = isPropertyOnly ? { ...builtType, isNullable: false } : builtType;
    const scope = this.parts.nestedTypeNamingService.createNestedScope(
      declaredModel.name,
      declaredModel.location,
      context,
      true,
    );
    if (type.kind === TypeReferenceKind.union) {
      const nonObjectType = this.parts.nestedTypeNamingService.nameUnionVariants(type, scope, []);
      return { ...noObjectFields, nonObjectType };
    }
    if (type.kind !== TypeReferenceKind.object) {
      return { ...noObjectFields, nonObjectType: type };
    }
    return this.buildObjectFields(type, scope);
  }

  /**
   * Builds the fields of a declared model whose schema is an object, or keeps the alias of one that
   * only composes a model to require names of it (`findRequiringAlias`).
   */
  private buildObjectFields(
    type: IObjectTypeReference,
    scope: INestedNamingScope,
  ): Pick<IModelDefinition, keyof typeof noObjectFields | 'nonObjectType'> {
    const aliased = this.findRequiringAlias(type);
    if (aliased !== null) {
      return {
        ...noObjectFields,
        objectConstraints: type.objectConstraints,
        nonObjectType: aliased,
      };
    }
    const { additionalProperties, isClosed, composedModels, unmergedTypes, objectConstraints } =
      type;
    const properties = this.parts.nestedTypeNamingService.nameNestedProperties(
      type.properties,
      scope,
    );
    return {
      properties,
      additionalProperties,
      isClosed,
      composedModels,
      unmergedTypes,
      objectConstraints,
      nonObjectType: null,
    };
  }

  /**
   * Finds the model an object only composes to require names of it (`composedRequired`): such an
   * object at a declared model's root stays the alias D56 writes, nullable as the object is.
   *
   * @returns the model reference, or `null` for any other object.
   */
  private findRequiringAlias(type: IObjectTypeReference): IModelTypeReference | null {
    const [onlyModel] = type.composedModels;
    const required = type.objectConstraints?.composedRequired ?? [];
    return onlyModel === undefined || !this.isOnlyComposition(type) || required.length === 0
      ? null
      : { ...onlyModel, isNullable: type.isNullable };
  }

  /** Whether an object is one composed model and nothing else: no field, no other part. */
  private isOnlyComposition(type: IObjectTypeReference): boolean {
    return (
      type.composedModels.length === 1 &&
      type.properties.length === 0 &&
      type.additionalProperties === null &&
      type.unmergedTypes.length === 0
    );
  }

  /**
   * Reads the extensions a declared model's schema hands on for later features (F8, D31): the Go
   * name it keeps (F23) and its naming overrides (F7).
   */
  private readCarriedExtensions(
    declaredModel: IDeclaredModel,
    context: ISchemaContext,
  ): Pick<IModelDefinition, 'keepsGoParamsName' | 'namingOverrides'> {
    const { schema, reference } = declaredModel;
    return {
      keepsGoParamsName: schema?.['x-stainless-go-rename-response-model'] === true,
      namingOverrides:
        reference === null || schema === null
          ? []
          : this.parts.namingOverrideExtensionService.readNamingOverrides(
              schema,
              reference.slice('#'.length),
              context,
            ),
    };
  }

  /**
   * Resolves a dotted model link (`ModelNamingService.formatModelLink`) to the declared model's
   * type name.
   *
   * @remarks
   * `<resource>.<model>` is cited; the form through sub-resources,
   * `<resource>.<subresource>.<model>`, is UNCONFIRMED (D38, ruling T31-a).
   *
   * @returns the name, or `null` when there is no link or it names no declared model
   *   (`Model/NotFound`).
   */
  private resolveLink(
    declaredModel: IDeclaredModel,
    target: string | null,
    declaredModels: readonly IDeclaredModel[],
    context: ISchemaContext,
  ): string | null {
    if (target === null) {
      return null;
    }
    const linked = declaredModels.find(
      ({ resourcePath, configName, aliasTarget }) =>
        aliasTarget === null &&
        this.parts.modelNamingService.formatModelLink(resourcePath, configName) === target,
    );
    if (linked === undefined) {
      context.collector.add({
        code: 'Model/NotFound',
        severity: DiagnosticSeverity.error,
        message: `The model ${this.parts.modelNamingService.formatModelLink(declaredModel.resourcePath, declaredModel.configName)} links to ${target}, which is not a declared model.`,
        location: declaredModel.location,
        target: null,
        fix: 'Name a declared model as <resource>.<model>, or <resource>.<subresource>.<model>.',
      });
      return null;
    }
    return linked.name;
  }
}
