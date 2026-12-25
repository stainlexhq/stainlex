import {
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  goTarget,
  sharedPackageName,
  sharedReferencePattern,
} from '../constants/go-target.constant.js';
import {
  findWholeBody,
  isDeclaredInResource,
  listRequestProperties,
  listResponseProperties,
  hasParamsStruct,
  listV1ParamsFields,
  listWrittenMethods,
  listWrittenResources,
  toV1ParamsEncoding,
} from '../constants/go-written-scope.constant.js';
import { listWrittenVariants } from '../constants/go-v1-union-scope.constant.js';
import { findRawBody } from '../constants/go-raw-content.constant.js';
import { listV1FieldImports, listV1ParamsImports } from '../constants/go-params-struct.constant.js';
import { isQueryField } from '../constants/go-params-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoV1ResourceFileParts } from '../interfaces/i-go-v1-resource-file-parts.js';
import type { IGoV1MethodResponse } from '../interfaces/i-go-v1-method-response.js';
import type { IGoV1Union } from '../interfaces/i-go-v1-union.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/**
 * Writes the v1 surface's resource files: one `<prefix>.go` per written resource, sub-resources included, with its
 * service and methods, its declared models and its methods' params, and `shared/union.go`.
 *
 * @remarks
 * The service and its methods come first, then the models, in model order, then each method's
 * params, in method order (O:agency.go@f279718 and L:card.go@008aeaf put the service, then the
 * methods, then the types). A union model is written as its response form, then its params form
 * (L:authrulev2.go:4519,4558@008aeaf).
 */
export class V1ResourceFileService {
  /**
   * @param parts - the naming, type, service, struct, union and source services it writes with.
   */
  constructor(private readonly parts: IGoV1ResourceFileParts) {}

  /**
   * Writes every type file of a v1 SDK.
   *
   * @param context - the SDK.
   * @returns the resource files in config order, then `shared/union.go` when any union has a
   *   primitive variant.
   * @throws UnwritableSdkModelException when a model or method v1 cannot write reaches here (a
   *   missed shape).
   */
  listFiles(context: IGoSdkContext): IOutputFile[] {
    const unions = listWrittenResources(context.model.resources).flatMap((resource) =>
      this.listResourceModels(resource, context).flatMap((definition) =>
        this.listModelUnions(definition, context),
      ),
    );
    const resourceFiles = listWrittenResources(context.model.resources).map((resource) =>
      this.buildFile(resource, unions, context),
    );
    const sharedFile = this.parts.v1UnionService.buildSharedUnionFile(unions, context);
    return sharedFile === null ? resourceFiles : [...resourceFiles, sharedFile];
  }

  /**
   * Renders declared models' declarations as a resource file does (`renderModel`), for package
   * `shared` (`SharedFileService`); a `$shared` union is refused, so none is a marker's union.
   *
   * @param models - declared models v1 writes.
   * @param context - the SDK, and the package being written.
   * @returns each model's declarations, in model order.
   */
  renderModels(models: readonly IModelDefinition[], context: IGoSdkContext): string[] {
    return models.map((definition) => this.renderModel(definition, [], context));
  }

  /**
   * Lists the packages declared models' declarations use (`listImports`), for package `shared`.
   *
   * @param models - declared models v1 writes.
   * @param context - the SDK.
   * @returns the import paths, unsorted.
   */
  listModelFileImports(models: readonly IModelDefinition[], context: IGoSdkContext): string[] {
    return this.listImports(models, [], context);
  }

  /** One resource's file: its service section, then its types. */
  private buildFile(
    resource: IGoWrittenResource,
    unions: readonly IGoV1Union[],
    context: IGoSdkContext,
  ): IOutputFile {
    const models = this.listResourceModels(resource, context);
    const paramsMethods = listWrittenMethods(resource.methods).filter((method) =>
      hasParamsStruct(method, GoSurface.v1),
    );

    const methodResponses = this.listMethodResponses(resource, context);
    const sections = [
      this.parts.goServiceRenderer.renderService(resource, context),
      ...models.map((definition) => this.renderModel(definition, unions, context)),
      ...methodResponses.map((response) => this.renderMethodResponse(response, context)),
      ...paramsMethods.map((method) => {
        const typeName = this.parts.goNamingService.toParamsTypeName(
          resource.resourcePath,
          method.name,
          context.namingContext,
        );
        return this.parts.v1StructService.renderParams(
          {
            typeName,
            description: null,
            enumOwnerName: typeName,
            declaresInlineEnums: true,
            fields: listV1ParamsFields(method),
            encoding: toV1ParamsEncoding(method),
            wholeBody: findWholeBody(method),
            isBesideRawBody: findRawBody(method) !== null,
            embeddedTypeNames: this.parts.goTypeService.goComposedBodyService
              .listEmbeddedModels(method, context)
              .map((embedded) => embedded.typeName),
          },
          context,
        );
      }),
    ];
    const imports = this.parts.goSourceService.renderImports([
      ...new Set([
        ...this.parts.goServiceRenderer.listImports(resource, context),
        ...this.listImports(models, paramsMethods, context),
        ...this.listMethodResponseImports(methodResponses, context),
        ...(sharedReferencePattern.test(sections.join('\n\n'))
          ? [`${context.modulePath}/${sharedPackageName}`]
          : []),
      ]),
    ]);
    return {
      path: this.parts.goNamingService.goFileNameService.toSourceFilePath(
        resource.resourcePath,
        context,
      ),
      content: `${context.header}package ${context.packageName}\n\n${imports}${sections.join('\n\n')}\n`,
    };
  }

  /** The resource's methods' own response structs (`V1InlineObjectService.toMethodResponse`), in method order. */
  private listMethodResponses(
    resource: IGoWrittenResource,
    context: IGoSdkContext,
  ): IGoV1MethodResponse[] {
    const { v1InlineObjectService } = this.parts.v1TypeService;
    return listWrittenMethods(resource.methods).flatMap((method) => {
      const response = v1InlineObjectService.toMethodResponse(method, context);
      return response === null ? [] : [response];
    });
  }

  /**
   * A method's own response struct (`V1InlineObjectService.toMethodResponse`), after the models and
   * before the params, in method order (L:card.go:375-943 models, 944-1180 method structs, 1181 params@008aeaf; O:arrivalanddeparture.go:65,
   * 399, 756@f279718); a map response is its named map type there, with no doc comment
   * (WG:store.go:52-54@21c4647e).
   */
  private renderMethodResponse(response: IGoV1MethodResponse, context: IGoSdkContext): string {
    const { name, type, mapType, embeddedTypeName } = response;
    if (mapType !== null) {
      return `type ${name} ${mapType}`;
    }
    return this.parts.v1StructService.renderResponseStruct(
      {
        name,
        ownerName: name,
        description: type.description,
        properties: type.properties,
        markerUnionNames: [],
        embeddedTypeName,
      },
      context,
    );
  }

  /**
   * The packages methods' own response structs use: `apijson`, and `time` for a `time.Time` field at
   * any depth. A named map type uses none (`toMapType` writes only untagged primitive values).
   */
  private listMethodResponseImports(
    responses: readonly IGoV1MethodResponse[],
    context: IGoSdkContext,
  ): string[] {
    const { v1InlineObjectService } = this.parts.v1TypeService;
    const structs = responses.filter(({ mapType }) => mapType === null);
    const fields = structs.flatMap(({ name, type }) => [
      ...listResponseProperties(type.properties),
      ...v1InlineObjectService
        .listInlineObjects(type.properties, name, context)
        .flatMap((inlineObject) => listResponseProperties(inlineObject.type.properties)),
    ]);
    return structs.length === 0
      ? []
      : [
          `${context.modulePath}/internal/apijson`,
          ...listV1FieldImports(this.hasTimeField(fields), false, ''),
        ];
  }

  /**
   * The packages a file's types use, each only when a declaration needs it, so no import is unused:
   * `apijson` for a struct, a JSON params struct or a registration; `param` and the packages of a
   * params struct beside a raw body (`listV1ParamsImports`); `net/url` and `apiquery` for a params
   * struct with a query field (O:arrivalanddeparture.go:10,15@f279718), beside a body too (M18 task 1420);
   * `reflect`, `gjson` and `shared` for a registration; `time` for a `time.Time` field.
   */
  private listImports(
    models: readonly IModelDefinition[],
    paramsMethods: readonly IMethodModel[],
    context: IGoSdkContext,
  ): string[] {
    const paramsFields = paramsMethods.flatMap(listV1ParamsFields);
    const isEncodedAs = (encoding: GoParamsEncoding): boolean =>
      paramsMethods.some((method) => toV1ParamsEncoding(method) === encoding);
    const hasRegistration = models
      .flatMap((definition) => this.listModelUnions(definition, context))
      .some(({ isParam }) => !isParam);
    const objectModels = models.filter(({ nonObjectType }) => nonObjectType === null);
    const hasStruct = objectModels.some(({ wireUse }) => wireUse !== ModelWireUse.request);
    const hasParamForm = objectModels.some(({ wireUse }) => wireUse !== ModelWireUse.response);
    const hasParams = isEncodedAs(GoParamsEncoding.json) || hasParamForm;
    const fields = [
      ...objectModels.flatMap((definition) => this.listFields(definition, context)),
      ...paramsFields,
    ];
    const { modulePath } = context;
    return [
      ...listV1FieldImports(this.hasTimeField(fields), paramsFields.some(isQueryField), modulePath),
      ...(hasRegistration ? ['reflect', 'github.com/tidwall/gjson', `${modulePath}/shared`] : []),
      ...(hasRegistration || hasStruct || hasParams ? [`${modulePath}/internal/apijson`] : []),
      ...listV1ParamsImports(paramsMethods, hasParamForm, modulePath),
    ];
  }

  /** Whether any field is a `time.Time`. */
  private hasTimeField(fields: ReadonlyArray<IParameterModel | IPropertyModel>): boolean {
    return fields.some(({ type }) => this.parts.v1TypeService.isTimeType(type));
  }

  /** One declared model's declarations, by what v1 writes it as. */
  private renderModel(
    definition: IModelDefinition,
    unions: readonly IGoV1Union[],
    context: IGoSdkContext,
  ): string {
    const kind = this.requireModelKind(definition, context);
    const { nonObjectType } = definition;
    if (kind === GoModelKind.enum && nonObjectType?.kind === TypeReferenceKind.enum) {
      return this.parts.v1StructService.renderEnum(
        definition.name,
        definition.description,
        nonObjectType,
        context,
      );
    }
    if (kind === GoModelKind.union) {
      const modelUnions = this.listModelUnions(definition, context);
      return [
        ...modelUnions.filter(({ isParam }) => !isParam),
        ...modelUnions.filter(({ isParam }) => isParam),
      ]
        .map((union) => this.parts.v1UnionService.renderUnion(union))
        .join('\n\n');
    }
    return this.renderObjectModel(definition, unions, context);
  }

  /**
   * An object model on each side of the wire that uses it: its response struct, then its params
   * form, `<Model>Param` (L:authrulev2.go:238,444@008aeaf); a request-only model has the params form
   * alone, with its inline enums after it (L:accountholder.go:701,840@008aeaf).
   */
  private renderObjectModel(
    definition: IModelDefinition,
    unions: readonly IGoV1Union[],
    context: IGoSdkContext,
  ): string {
    const { name, wireUse } = definition;
    const hasResponseForm = wireUse !== ModelWireUse.request;
    const markerUnionNames = unions
      .filter(
        ({ isParam, variants }) =>
          !isParam &&
          variants.some(({ type }) => type.kind === TypeReferenceKind.model && type.name === name),
      )
      .map((union) => union.name);
    const paramsForm = {
      typeName: this.parts.goTypeService.toParamFormName(name),
      description: definition.description,
      enumOwnerName: name,
      declaresInlineEnums: !hasResponseForm,
      fields: listRequestProperties(definition.properties),
      encoding: GoParamsEncoding.json,
      wholeBody: null,
      isBesideRawBody: false,
      embeddedTypeNames: [],
    };
    return [
      ...(hasResponseForm
        ? [this.parts.v1StructService.renderModel(definition, markerUnionNames, context)]
        : []),
      ...(wireUse === ModelWireUse.response
        ? []
        : [this.parts.v1StructService.renderParams(paramsForm, context)]),
    ].join('\n\n');
  }

  /**
   * The unions a model declares: an object model's inline unions, or a union model's params form
   * then its response form, each on the side of the wire that uses it.
   */
  private listModelUnions(definition: IModelDefinition, context: IGoSdkContext): IGoV1Union[] {
    const { nonObjectType: type, wireUse } = definition;
    if (type === null) {
      return wireUse === ModelWireUse.request
        ? []
        : this.parts.v1StructService.listInlineUnions(definition, context);
    }
    if (type.kind !== TypeReferenceKind.union) {
      return [];
    }
    const forms = [
      ...(wireUse === ModelWireUse.response ? [] : [true]),
      ...(wireUse === ModelWireUse.request ? [] : [false]),
    ];
    return forms.map((isParam) => ({
      name: this.parts.v1TypeService.toUnionName(definition.name, isParam),
      description: definition.description,
      variants: listWrittenVariants(type),
      isParam,
    }));
  }

  /**
   * The properties an object model declares on the sides of the wire that use it, its response
   * inline objects' at every depth included (task 636 B3-v1).
   */
  private listFields(definition: IModelDefinition, context: IGoSdkContext): IPropertyModel[] {
    const { name, properties, wireUse } = definition;
    const responseProperties =
      wireUse === ModelWireUse.request ? [] : listResponseProperties(properties);
    return [
      ...responseProperties,
      ...this.parts.v1TypeService.v1InlineObjectService
        .listInlineObjects(responseProperties, name, context)
        .flatMap(({ type }) => listResponseProperties(type.properties)),
      ...(wireUse === ModelWireUse.response ? [] : listRequestProperties(properties)),
    ];
  }

  /** The models a written resource declares and v1 writes, in model order. */
  private listResourceModels(
    resource: IGoWrittenResource,
    context: IGoSdkContext,
  ): IModelDefinition[] {
    return context.model.models.filter(
      (definition) =>
        isDeclaredInResource(definition, resource) &&
        !definition.excludedTargets.includes(goTarget),
    );
  }

  /**
   * What v1 writes a model as.
   *
   * @throws UnwritableSdkModelException when v1 cannot write it (a missed shape).
   */
  private requireModelKind(definition: IModelDefinition, context: IGoSdkContext): GoModelKind {
    const kind = this.parts.v1TypeService.resolveModelKind(definition, context);
    if (kind === null) {
      throw new UnwritableSdkModelException(goTarget, `model ${definition.name}`, 'its type');
    }
    return kind;
  }
}
