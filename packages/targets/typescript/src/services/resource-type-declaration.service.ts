import { type IMethodModel, type IModelDefinition, type ISdkModel } from '@stainlex/sdk-model';
import { type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';

import { toPathFallbackMethod } from '../constants/path-transport.constant.js';
import { resolveSplitParamsBase } from '../constants/streaming-method.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { toUnwritableShape } from '../constants/unwritable-shape-owners.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { IResourceTypeDeclarationParts } from '../interfaces/i-resource-type-declaration-parts.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';

/**
 * Declares the types a resource file (or `top-level.ts`) owns, and lists the models those types use:
 * the models a resource declares, and its methods' response and params types.
 *
 * @remarks
 * An alias method reuses its target's types, so the types of a method and its aliases are declared
 * once, by the first of them the file writes: the target, or an alias when the target is excluded
 * from TypeScript (F6, acceptance 3).
 *
 * A paginated method whose item is a declared model also declares the alias of its page,
 * `export type CardsPage = CursorPage<Card>` (F13), once per file however many methods share it.
 *
 * A model with a `param_model` is written as its params model in a method's params type, and the
 * file imports the params model there; a declared model, a response type and a nested response type
 * name the models their spec names (F7, F21).
 *
 * A declared model used on both sides of the wire, with no params model, is declared twice, `X`
 * then its Param form `XParam`, in one file (TS-2, M2-Q40 as changed by OD-6; CF's pairs, such as
 * `EveryoneRule` and `EveryoneRuleParam`). `X` leaves out the `writeOnly` fields and `XParam` the
 * `readOnly` ones, each keeping the others required as the spec says; a request position names
 * `XParam`. A model used on one side keeps protocol task 51's one shared type, with both kinds
 * written optional; a field of a model used in requests only is a request position, so it names a
 * both-sided model's Param form (OD-58). A Param name another written type already has is refused
 * (`listParamVariantClashShapes`). Each form declares its own nested types in its own namespace,
 * `X.Meta` without the `writeOnly` fields and `XParam.Meta` without the `readOnly` ones, at every
 * depth (OD-64). An alias of a both-sided model is declared twice too, `type A = X` then
 * `type AParam = XParam` (OD-64; UNCONFIRMED (D38) against Stainless).
 *
 * The types of a resource's websocket and webhook-unwrap methods are `MethodOwnedTypeService`'s.
 */
export class ResourceTypeDeclarationService {
  /**
   * @param parts - lists the models TypeScript writes, declares each type, builds each type's scope
   *   and lists the models a type uses, names each page alias and page class, and declares each
   *   method's own types.
   */
  constructor(private readonly parts: IResourceTypeDeclarationParts) {}

  /**
   * Names the types a list of methods declares: each response type with an inferred name, then each
   * params type, then each page alias.
   *
   * @param methods - the written methods of one resource or of the client.
   * @param model - the SDK model, whose casing names the page aliases.
   * @returns the type names, in declaration order; one set per method and its aliases.
   */
  listMethodTypeNames(methods: readonly IMethodModel[], model: ISdkModel): string[] {
    const declaringMethods = this.listDeclaringMethods(methods);
    const { methodTypeDeclarationService } = this.parts;
    return [
      ...declaringMethods.flatMap((method) =>
        methodTypeDeclarationService.listResponseTypeNames(method),
      ),
      ...declaringMethods.flatMap((method) =>
        methodTypeDeclarationService.listParamsTypeNames(method),
      ),
      ...this.buildPageAliasDeclarations(declaringMethods, model).map(({ name }) => name),
    ];
  }

  /**
   * Names the method types a file declares and exports but no namespace and no index above the
   * resource re-exports: each dual-mode method's `<Base>Base`, which AN's `Messages` namespace,
   * `resources/index.ts` and client namespace leave out, as Beta's do (AN-M2b 10). Whether the
   * resource's own directory index lists it is UNCONFIRMED: AN's `messages/index.ts` does, Beta's
   * `beta/messages/index.ts` does not; it stays listed there.
   *
   * @param methods - the written methods of one resource or of the client.
   * @returns the type names.
   */
  listFileOnlyTypeNames(methods: readonly IMethodModel[]): string[] {
    return this.listDeclaringMethods(methods).flatMap((method) => {
      const base = resolveSplitParamsBase(method);
      return base === null ? [] : [`${base}Base`];
    });
  }

  /**
   * Declares the models a resource declares that TypeScript writes, each with its nested types, and
   * a model used on both sides of the wire then with its Param form and the Param form's nested
   * types, as Cloudflare's SDK orders them.
   *
   * @param resourcePath - the declaring resource's snake_case names from the top.
   * @param model - the SDK model.
   * @returns the declarations, in the SDK model's order: `X`, its namespace, `XParam`, then its
   *   namespace.
   */
  buildModelDeclarations(
    resourcePath: readonly string[],
    model: ISdkModel,
  ): ITypeScriptDeclaration[] {
    const { typePositionService } = this.parts;
    const paramScope = typePositionService.buildScope(TypePosition.requestModel, model.models);
    return this.parts.resourceLayoutService
      .listWrittenModels(resourcePath, model)
      .flatMap((definition) => {
        const paramVariant = typePositionService.toParamVariant(definition, model.models);
        return [
          ...this.buildModelForm(
            definition,
            typePositionService.buildDeclarationScope(definition, model.models),
          ),
          ...(paramVariant === null ? [] : this.buildModelForm(paramVariant, paramScope)),
        ];
      });
  }

  /** Declares one form of a declared model, then the namespace of its nested types, in one scope. */
  private buildModelForm(
    definition: IModelDefinition,
    scope: ITypeScope,
  ): ITypeScriptDeclaration[] {
    const { typeDeclarationService } = this.parts;
    return [
      typeDeclarationService.buildModelDeclaration(definition, scope),
      ...typeDeclarationService.buildNestedNamespaces(
        definition.name,
        typeDeclarationService.toModelHolders(definition),
        scope,
      ),
    ];
  }

  /**
   * Declares the methods' own types: every response type with an inferred name, then every params
   * type, each with its nested types. A path field a client option fills arrives optional
   * (`toPathFallbackMethod`).
   *
   * @param methods - the written methods of one resource or of the client.
   * @param model - the SDK model, whose interface models a params type may extend and whose models
   *   have params models.
   * @param moduleAlias - the name the file imports itself as, which a dual-mode method's mode
   *   aliases go through (`MethodTypeDeclarationService.buildParamsDeclarations`).
   * @returns the declarations; one set per method and its aliases.
   */
  buildMethodTypeDeclarations(
    methods: readonly IMethodModel[],
    model: ISdkModel,
    moduleAlias: string,
  ): ITypeScriptDeclaration[] {
    const declaringMethods = this.listDeclaringMethods(methods);
    const requestScope = this.parts.typePositionService.buildScope(
      TypePosition.request,
      model.models,
    );
    const responseScope = this.parts.typePositionService.buildScope(
      TypePosition.response,
      model.models,
    );
    const { methodTypeDeclarationService } = this.parts;
    return [
      ...declaringMethods.flatMap((method) =>
        methodTypeDeclarationService.buildResponseDeclarations(method, responseScope),
      ),
      ...declaringMethods.flatMap((method) =>
        methodTypeDeclarationService.buildParamsDeclarations(
          toPathFallbackMethod(method, model.client),
          requestScope,
          this.parts.pageParamsService.resolvePageParamsBase(method, model),
          moduleAlias,
        ),
      ),
      ...this.buildPageAliasDeclarations(declaringMethods, model),
    ];
  }

  /**
   * Lists the names the SDK's HTTP-side types have: every written model's and its Param form's
   * (TS-2), and every inferred type name of the written methods (their response and params types
   * and page aliases). A websocket or webhook type name must not repeat one of them.
   *
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @returns the names, possibly repeated.
   */
  listWrittenTypeNames(locations: readonly IResourceLocation[], model: ISdkModel): string[] {
    const methodLists = [
      model.client.methods,
      ...locations.map(({ resource }) => resource.methods),
    ];
    return [
      ...model.models
        .filter(({ excludedTargets }) => !excludedTargets.includes(typescriptTarget))
        .flatMap((definition) =>
          this.parts.typePositionService.listTypeNames(definition, model.models),
        ),
      ...methodLists.flatMap((methods) =>
        this.listMethodTypeNames(
          this.parts.resourceLayoutService.listWrittenMethods(methods),
          model,
        ),
      ),
    ];
  }

  /**
   * Declares each page alias the methods need (F13): `export type CardsPage = CursorPage<Card>`
   * for a paginated method whose item is a declared model and whose alias name is free.
   *
   * @param declaringMethods - the methods that declare types.
   * @param model - the SDK model, whose casing names the alias and the page class.
   * @returns one declaration per alias name, in method order.
   */
  private buildPageAliasDeclarations(
    declaringMethods: readonly IMethodModel[],
    model: ISdkModel,
  ): ITypeScriptDeclaration[] {
    const scope = this.parts.typePositionService.buildScope(TypePosition.response, model.models);
    const declarations = new Map<string, ITypeScriptDeclaration>();
    for (const { pagination } of declaringMethods) {
      if (pagination?.hasPageAlias !== true || pagination.itemName === null) {
        continue;
      }
      const name = this.parts.typeScriptNamingService.toPageAliasName(
        pagination.itemName,
        pagination.schemeName,
        model.casing,
      );
      const pageClass = this.parts.typeScriptNamingService.toPascalCase(
        pagination.schemeName,
        model.casing,
      );
      declarations.set(name, {
        kind: TypeScriptDeclarationKind.typeAlias,
        name,
        isExported: true,
        docComment: null,
        heritage: null,
        members: [],
        initializer: `${pageClass}<${this.parts.typeDeclarationService.renderType(pagination.itemType, scope)}>`,
      });
    }
    return [...declarations.values()];
  }

  /**
   * Lists every model a file uses: in the models it declares, and its methods' responses and params.
   *
   * @param ownModelsPath - the resource path whose models the file declares, or `null` for none.
   * @param methods - the file's written methods.
   * @param model - the SDK model.
   * @returns the model names, with repeats, in use order. A params type uses a model with a params
   *   model as that params model; a response, and the item of a paginated method's page, use the
   *   model itself.
   */
  listUsedModelNames(
    ownModelsPath: readonly string[] | null,
    methods: readonly IMethodModel[],
    model: ISdkModel,
  ): string[] {
    const requestScope = this.parts.typePositionService.buildScope(
      TypePosition.request,
      model.models,
    );
    const responseScope = this.parts.typePositionService.buildScope(
      TypePosition.response,
      model.models,
    );
    return [
      ...(ownModelsPath === null
        ? []
        : this.parts.resourceLayoutService
            .listWrittenModels(ownModelsPath, model)
            .flatMap((definition) => this.listDefinitionModelNames(definition, model))),
      ...methods.flatMap((method) => [
        ...(method.responseType === null
          ? []
          : this.parts.typePositionService.listModelNames(method.responseType, responseScope)),
        ...this.parts.methodTypeDeclarationService.listEventModelNames(method, responseScope),
        ...(method.pagination === null
          ? []
          : this.parts.typePositionService.listModelNames(
              method.pagination.itemType,
              responseScope,
            )),
        ...this.parts.typePositionService
          .resolveComposedModels(method.paramsComposedModels, requestScope)
          .map(({ name }) => name),
        ...method.parameters.flatMap((parameter) =>
          this.parts.typePositionService.listModelNames(parameter.type, requestScope),
        ),
      ]),
    ];
  }

  /**
   * Lists each model TypeScript leaves out (skip, only or an x-stainless skip) that a written type
   * uses, which would otherwise name a type that does not exist; writing it inline instead is not
   * supported yet.
   *
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @param methodOwnedModelNames - the models the written websocket and webhook types use
   *   (`MethodOwnedTypeService.listMethodOwnedModelNames`).
   * @returns one shape per such model, in the order its first use comes.
   */
  listExcludedModelShapes(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
    methodOwnedModelNames: readonly string[],
  ): IUnwritableShape[] {
    const { resourceLayoutService } = this.parts;
    const methods = [
      ...locations.flatMap(({ resource }) =>
        resourceLayoutService.listWrittenMethods(resource.methods),
      ),
      ...resourceLayoutService.listWrittenMethods(model.client.methods),
    ];
    const usedNames = [
      ...model.models
        .filter(({ excludedTargets }) => !excludedTargets.includes(typescriptTarget))
        .flatMap((definition) => this.listDefinitionModelNames(definition, model)),
      ...this.listUsedModelNames(null, methods, model),
      ...methodOwnedModelNames,
    ];
    return model.models
      .filter(
        (definition) =>
          definition.excludedTargets.includes(typescriptTarget) &&
          this.parts.typePositionService
            .listTypeNames(definition, model.models)
            .some((name) => usedNames.includes(name)),
      )
      .sort((first, second) => usedNames.indexOf(first.name) - usedNames.indexOf(second.name))
      .map(({ name, specPointer }) =>
        toUnwritableShape(
          UnwritableShapeKind.excludedModelUsed,
          specPointer,
          `model ${name}: it is excluded from typescript (skip, only or an x-stainless skip) but a written type uses it`,
        ),
      );
  }

  /**
   * Lists each both-sided model whose Param form another written type is already named, such as a
   * declared model `AddressParam` beside a both-sided `Address`, another Param form or an inferred
   * method type name (OD-58.2): both would be declared and exported under one name.
   *
   * @param locations - every written resource.
   * @param model - the SDK model.
   * @returns one shape per claimed Param name, at the both-sided model's schema.
   */
  listParamVariantClashShapes(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): IUnwritableShape[] {
    const writtenNames = this.listWrittenTypeNames(locations, model);
    return model.models
      .filter(({ excludedTargets }) => !excludedTargets.includes(typescriptTarget))
      .flatMap((definition) => {
        const paramVariant = this.parts.typePositionService.toParamVariant(
          definition,
          model.models,
        );
        if (
          paramVariant === null ||
          writtenNames.indexOf(paramVariant.name) === writtenNames.lastIndexOf(paramVariant.name)
        ) {
          return [];
        }
        return [
          toUnwritableShape(
            UnwritableShapeKind.paramVariantTypeNameClash,
            definition.specPointer,
            `model ${definition.name}: its Param form ${paramVariant.name} is a name another type already has; rename the model or the other type`,
          ),
        ];
      });
  }

  /**
   * Lists the models one model's declaration uses: the model it aliases, the models it composes, its
   * fields' types, or the type it is a type alias of; for a model used on both sides of the wire,
   * then those its Param form uses, as its request-model scope names them (TS-2).
   *
   * @param definition - the model.
   * @param model - the SDK model; a declared model is written as its spec authors it.
   * @returns the model names, with repeats.
   */
  listDefinitionModelNames(definition: IModelDefinition, model: ISdkModel): string[] {
    const { typePositionService } = this.parts;
    const paramVariant = typePositionService.toParamVariant(definition, model.models);
    return [
      ...this.listDeclarationModelNames(
        definition,
        typePositionService.buildDeclarationScope(definition, model.models),
      ),
      ...(paramVariant === null
        ? []
        : this.listDeclarationModelNames(
            paramVariant,
            typePositionService.buildScope(TypePosition.requestModel, model.models),
          )),
    ];
  }

  /** Lists the models one declaration of a model uses, as the scope it is written in names them. */
  private listDeclarationModelNames(definition: IModelDefinition, scope: ITypeScope): string[] {
    const { typePositionService } = this.parts;
    return [
      ...(definition.aliasOf === null ? [] : [definition.aliasOf]),
      ...typePositionService
        .resolveComposedModels(definition.composedModels, scope)
        .map(({ name }) => name),
      ...typePositionService.listInheritedPropertyModelNames(definition, scope),
      ...definition.unmergedTypes.flatMap((type) =>
        typePositionService.listModelNames(type, scope),
      ),
      ...definition.properties.flatMap((property) =>
        typePositionService.listModelNames(property.type, scope),
      ),
      ...(definition.additionalProperties === null
        ? []
        : typePositionService.listModelNames(definition.additionalProperties, scope)),
      ...(definition.nonObjectType === null
        ? []
        : typePositionService.listModelNames(definition.nonObjectType, scope)),
    ];
  }

  /**
   * Picks the methods that declare types: the first written one of each method and its aliases,
   * which share the same types.
   */
  private listDeclaringMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return methods.filter(
      (method, index) =>
        methods.findIndex(
          (earlier) => (earlier.aliasOf ?? earlier.name) === (method.aliasOf ?? method.name),
        ) === index,
    );
  }
}
