import {
  findDeclaredResponseType,
  type IMethodModel,
  type IModelDefinition,
  type ISdkModel,
  isParamsField,
  isPositionalArgument,
} from '@stainlex/sdk-model';
import {
  type ITargetInspection,
  type IUnwritableShape,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';

import { keepFirst } from '../constants/keep-first.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { TypePosition } from '../enums/type-position.enum.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { IUnwritableShapeFinderParts } from '../interfaces/i-unwritable-shape-finder-parts.js';

/**
 * Finds every shape of the SDK model the TypeScript writer cannot write yet, before anything is
 * written, so core reports each as `Unsupported/NotYetWritten` in `lint` and `build` alike and does
 * not build the target (design §3C, G22, G47-I5).
 *
 * @remarks
 * Walks exactly what `TypeScriptWriter.write` writes: the package, the client, the resource layout,
 * every written method with its parameter and response types, every written model, the models
 * those types use, and the README examples; and each written resource's websocket method, its path
 * and its event and query types (F14), and its webhook-unwrap methods' key options and event
 * unions (F17). Each check lives beside the code that writes the
 * shape (`list…Shapes` on the client, layout, method and type writers), so writing and refusing
 * read one rule.
 */
export class UnwritableShapeFinderService {
  /**
   * @param parts - the writers whose checks the finder runs.
   */
  constructor(private readonly parts: IUnwritableShapeFinderParts) {}

  /**
   * Lists every unwritable shape of a model, and the Warnings its generated tests raise, in one pass
   * (D4 review I2).
   *
   * @param model - the SDK model.
   * @returns the shapes in model order: the package, the client, the layout, each written method in
   *   layout order (the client's last), each written model, then the excluded models used, then what stops the MCP server; each
   *   once. The warnings are the `Test/ValueOmitted` of each written method's tests, in the same
   *   method order, each once across methods, so a model reached by several warns once (T11, D4;
   *   review M1).
   */
  inspect(model: ISdkModel): ITargetInspection {
    const { clientShapeService, resourceLayoutService } = this.parts;
    const locations = resourceLayoutService.listWrittenResources(model);
    const responseScope = this.parts.typePositionService.buildScope(
      TypePosition.response,
      model.models,
    );
    const methods = this.flatMapWrittenMethods(model, (ownerPath, method) => [
      this.inspectMethod(ownerPath, method, model, responseScope),
    ]);
    const writtenModels = model.models.filter(
      ({ excludedTargets }) => !excludedTargets.includes(typescriptTarget),
    );
    const shapes = [
      ...clientShapeService.listClientShapes(model),
      ...resourceLayoutService.listLayoutShapes(locations, model),
      ...this.listWebSocketShapes(locations, model),
      ...this.parts.webhookMethodService.listWebhookShapes(locations, model),
      ...methods.flatMap(({ shapes }) => shapes),
      ...writtenModels.flatMap((definition) => this.listModelShapes(definition, responseScope)),
      ...writtenModels.flatMap((definition) => this.listParamFormHidingShapes(definition, model)),
      ...this.parts.namingOverrideShapeService.listClashShapes(model, writtenModels),
      ...this.parts.resourceTypeDeclarationService.listParamVariantClashShapes(locations, model),
      ...this.parts.resourceTypeDeclarationService.listExcludedModelShapes(
        locations,
        model,
        locations.flatMap((location) =>
          this.parts.methodOwnedTypeService.listMethodOwnedModelNames(location, model),
        ),
      ),
      ...this.parts.mcpShapeFinderService.listShapes(model),
    ];
    return {
      shapes: keepFirst(shapes, ({ kind, specPointer, description }) =>
        [kind, specPointer ?? '', description].join(' '),
      ),
      warnings: keepFirst(
        methods.flatMap(({ warnings }) => warnings),
        ({ specPointer, description }) => `${specPointer ?? ''} ${description}`,
      ),
    };
  }

  /**
   * Runs `list` over each written method, the resources' in layout order and then the client's,
   * with the dotted resource path it is on, or `client`, and joins what it lists.
   */
  private flatMapWrittenMethods<TItem>(
    model: ISdkModel,
    list: (ownerPath: string, method: IMethodModel) => TItem[],
  ): TItem[] {
    const { resourceLayoutService } = this.parts;
    return [
      ...resourceLayoutService
        .listWrittenResources(model)
        .flatMap(({ names, resource }) =>
          resourceLayoutService
            .listWrittenMethods(resource.methods)
            .flatMap((method) => list(names.join('.'), method)),
        ),
      ...resourceLayoutService
        .listWrittenMethods(model.client.methods)
        .flatMap((method) => list('client', method)),
    ];
  }

  /**
   * Lists what the written resources' websocket methods cannot be written with (F14): their own
   * shapes (`WebSocketFileService.listWebSocketShapes`), then what each event union and query,
   * declared as a response type is, cannot hold, located at the method's config key.
   */
  private listWebSocketShapes(
    locations: readonly IResourceLocation[],
    model: ISdkModel,
  ): IUnwritableShape[] {
    const { methodOwnedTypeService, typePositionService, typeShapeService } = this.parts;
    return [
      ...this.parts.webSocketFileService.listWebSocketShapes(locations, model),
      ...locations.flatMap((location) =>
        methodOwnedTypeService
          .listMethodOwnedTypes(location, model)
          .flatMap(({ name, type, position, declaredKind, configKeyPath }) =>
            typeShapeService.listDeclaredTypeShapes(
              {
                name,
                type,
                subject: `${declaredKind} ${name}`,
                declaredKind,
                specPointer: null,
                configKeyPath,
              },
              typePositionService.buildScope(position, model.models),
            ),
          ),
      ),
    ];
  }

  /**
   * Lists what one written method cannot be written with: its own shapes, then its parameters'
   * types and its params type's nested types, then its response type's, then its tests'; and the
   * Warnings its tests raise. A method refused for its request body (`nonJsonRequestBody`) is
   * listed with its own and response shapes alone: its parameters may hold a file (F15), which is
   * neither typed nor given a test value yet, so they are not inspected. The skip follows the
   * refusal, so it ends wherever the refusal is lifted.
   */
  private inspectMethod(
    ownerPath: string,
    method: IMethodModel,
    model: ISdkModel,
    responseScope: ITypeScope,
  ): ITargetInspection {
    const {
      methodShapeService,
      typeShapeService,
      methodTypeDeclarationService,
      typePositionService,
    } = this.parts;
    const requestScope = typePositionService.changePosition(responseScope, TypePosition.request);
    const subject = `method ${ownerPath}.${method.name}`;
    const methodShapes = methodShapeService.listMethodShapes(
      ownerPath,
      method,
      model,
      responseScope,
    );
    if (methodShapes.some(({ kind }) => kind === UnwritableShapeKind.nonJsonRequestBody)) {
      return {
        shapes: [...methodShapes, ...this.listResponseShapes(method, subject, responseScope)],
        warnings: [],
      };
    }
    const fields = method.parameters.filter(isParamsField);
    const tests = this.parts.endpointTestFileService.inspectTests(ownerPath, method, model);
    const shapes = [
      ...methodShapes,
      ...typeShapeService.listNestingShapes(
        subject,
        method.parameters.map(({ type }) => type),
        method.specPointer,
      ),
      ...method.parameters.flatMap(({ type, wireName, specPointer }) =>
        typeShapeService.listTypeShapes(type, `parameter ${wireName} of ${subject}`, specPointer),
      ),
      ...(method.paramsTypeName === null
        ? []
        : typeShapeService.listNestedShapes(
            method.paramsTypeName,
            methodTypeDeclarationService.toParamsProperties(fields),
            requestScope,
          )),
      ...this.listResponseShapes(method, subject, responseScope),
      ...this.listMethodConflictShapes(method, subject, requestScope),
      ...tests.shapes,
      ...this.parts.namingOverrideShapeService.listMethodShapes(subject, method),
    ];
    return { shapes, warnings: tests.warnings };
  }

  /**
   * Lists the properties two parts of a composition declare with different types, in a method's
   * params type (which also inherits the models its body composes), its positional parameters'
   * types, all written in the request scope, and its response type.
   */
  private listMethodConflictShapes(
    method: IMethodModel,
    subject: string,
    requestScope: ITypeScope,
  ): IUnwritableShape[] {
    const { methodTypeDeclarationService, typeShapeService, typePositionService } = this.parts;
    const responseScope = typePositionService.changePosition(requestScope, TypePosition.response);
    const { specPointer, responseType, paramsTypeName, paramsComposedModels } = method;
    const fields = method.parameters.filter(isParamsField);
    const paramsSource = {
      properties: methodTypeDeclarationService.toParamsProperties(fields),
      additionalProperties: null,
      isClosed: false,
      composedModels: paramsComposedModels,
      unmergedTypes: [],
      objectConstraints: null,
    };
    return [
      ...typeShapeService.listConflictShapes(
        `params type ${paramsTypeName ?? ''} of ${subject}`,
        paramsSource,
        requestScope,
        specPointer,
      ),
      ...method.parameters
        .filter(isPositionalArgument)
        .flatMap(({ type }) =>
          typeShapeService.listTypeConflictShapes(subject, type, requestScope, specPointer),
        ),
      ...(responseType === null
        ? []
        : typeShapeService.listTypeConflictShapes(
            subject,
            responseType,
            responseScope,
            specPointer,
          )),
    ];
  }

  /**
   * Lists what a method's response type cannot be written with (a paginated method's is its inline
   * item, as `findDeclaredResponseType` says, and a declared-model item has none): declared as an interface of its
   * properties under its inferred name when it is a plain object, else written in place, and the
   * nested types of an object either way, as `ResourceTypeDeclarationService` declares them.
   */
  private listResponseShapes(
    method: IMethodModel,
    subject: string,
    responseScope: ITypeScope,
  ): IUnwritableShape[] {
    const { responseTypeName, specPointer } = method;
    const responseType = findDeclaredResponseType(method);
    return responseType === null
      ? []
      : this.parts.typeShapeService.listDeclaredTypeShapes(
          {
            name: responseTypeName,
            type: responseType,
            subject: `the response of ${subject}`,
            declaredKind: 'response type',
            specPointer,
            configKeyPath: null,
          },
          responseScope,
        );
  }

  /**
   * Lists what a written model cannot be written with: the TypeScript naming overrides TypeScript
   * refuses (F7), a type alias whose aliased models lead back to it, and, for a model that is no
   * config alias, what its type alias cannot hold, the parts an interface would drop, and its
   * properties' types.
   */
  private listModelShapes(definition: IModelDefinition, scope: ITypeScope): IUnwritableShape[] {
    const subject = `model ${definition.name}`;
    const { specPointer } = definition;
    return [
      ...this.parts.namingOverrideShapeService.listModelShapes(definition),
      ...this.parts.typeShapeService.listAliasCycleShapes(definition, subject, scope),
      ...(definition.aliasOf === null
        ? this.listModelBodyShapes(definition, subject, specPointer, scope)
        : []),
    ];
  }

  /**
   * Lists each nested type of a both-sided model's Param form named like a model a nested type of
   * that namespace uses (`hiddenModel`; TS-2, OD-64, 110 review I1): inside `XParam`'s namespace,
   * which names Param forms (`GroupRuleParam`), the name would resolve to the nested type. Only this
   * kind is kept, because the nested types' members are X's, whose other shapes X's own check lists.
   */
  private listParamFormHidingShapes(
    definition: IModelDefinition,
    model: ISdkModel,
  ): IUnwritableShape[] {
    const { typePositionService, typeDeclarationService, typeShapeService } = this.parts;
    const paramVariant = typePositionService.toParamVariant(definition, model.models);
    if (paramVariant === null) {
      return [];
    }
    return typeShapeService
      .listNestedShapes(
        paramVariant.name,
        typeDeclarationService.toModelHolders(paramVariant),
        typePositionService.buildScope(TypePosition.requestModel, model.models),
      )
      .filter(({ kind }) => kind === UnwritableShapeKind.hiddenModel);
  }

  /**
   * Lists what a model's interface cannot hold, or what its type alias cannot hold when its schema
   * is an enum, constant, primitive, array, union or another model.
   */
  private listModelBodyShapes(
    definition: IModelDefinition,
    subject: string,
    specPointer: string | null,
    scope: ITypeScope,
  ): IUnwritableShape[] {
    const { typeShapeService, typeDeclarationService } = this.parts;
    const { nonObjectType } = definition;
    if (nonObjectType !== null && typeDeclarationService.isTypeAliasType(nonObjectType)) {
      return [
        ...typeShapeService.listTypeShapes(nonObjectType, subject, specPointer),
        ...typeShapeService.listNestedShapes(
          definition.name,
          [{ type: nonObjectType, specPointer }],
          scope,
        ),
        ...typeShapeService.listNestingShapes(subject, [nonObjectType], specPointer),
        ...typeShapeService.listTypeConflictShapes(subject, nonObjectType, scope, specPointer),
      ];
    }
    return this.listObjectModelShapes(definition, subject, specPointer, scope);
  }

  /**
   * Lists what an object model's interface, or its intersection when it composes models, cannot
   * hold: a property its parts declare with different types, its properties'
   * types, its nested types and how deep they nest.
   */
  private listObjectModelShapes(
    definition: IModelDefinition,
    subject: string,
    specPointer: string | null,
    scope: ITypeScope,
  ): IUnwritableShape[] {
    const { typeShapeService } = this.parts;
    return [
      ...typeShapeService.listConflictShapes(subject, definition, scope, specPointer),
      ...typeShapeService.listMemberTypeShapes(subject, definition, specPointer),
      ...definition.unmergedTypes.flatMap((type) =>
        typeShapeService.listTypeShapes(type, subject, specPointer),
      ),
      ...typeShapeService.listNestedShapes(
        definition.name,
        [
          ...definition.properties,
          ...definition.unmergedTypes.map((type) => ({ type, specPointer })),
        ],
        scope,
      ),
      ...typeShapeService.listNestingShapes(
        subject,
        definition.properties.map(({ type }) => type),
        specPointer,
      ),
    ];
  }
}
