import {
  type IEnumTypeReference,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import {
  hasParamsStruct,
  listRequestProperties,
  listResponseProperties,
  listV1ParamsFields,
} from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredForm } from '../interfaces/i-go-declared-form.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { V1TypeService } from './v1-type.service.js';

/**
 * Names what the v1 Go writer declares for each model and method, through the same naming calls
 * `V1ResourceFileService` and `V1StructService` render with, so the surface-positions sidecar (F41,
 * design 3 §10.2) records each nested type and enum constant with the form that declares it.
 *
 * @remarks
 * v1 declares, per form: a response struct, its inline enums (with their constants), inline objects
 * (recursively) and inline unions; a params struct and, when it owns them, its inline enums; an enum
 * with its constants; a union's two forms (`V1TypeService.toUnionName`).
 */
export class GoV1DeclaredNameService {
  /**
   * @param v1TypeService - names v1's inline types, params forms, unions and enum constants.
   * @param goNamingService - names a method's params type.
   * @param goTypeService - names a declared model's params form.
   */
  constructor(
    private readonly v1TypeService: V1TypeService,
    private readonly goNamingService: GoNamingService,
    private readonly goTypeService: GoTypeService,
  ) {}

  /**
   * Lists the forms v1 writes a declared model as.
   *
   * @param definition - the declared model.
   * @param context - the SDK model and its naming.
   * @returns its forms; none for a model v1 does not write.
   */
  listModelForms(definition: IModelDefinition, context: IGoTypeContext): IGoDeclaredForm[] {
    const { name, wireUse, nonObjectType } = definition;
    const kind = this.v1TypeService.resolveModelKind(definition, context);
    if (kind === GoModelKind.enum && nonObjectType?.kind === TypeReferenceKind.enum) {
      return [{ names: this.listEnumNames(name, nonObjectType, context), position: wireUse }];
    }
    if (kind === GoModelKind.union) {
      return this.listSides(definition).map((position) => ({
        names: [this.v1TypeService.toUnionName(name, position === ModelWireUse.request)],
        position,
      }));
    }
    return kind === GoModelKind.object ? this.listObjectForms(definition, context) : [];
  }

  /**
   * Lists an object model's forms: its response struct with what it nests, and its params form
   * (`<Model>Param`) with the inline enums it declares when it has no response struct.
   */
  private listObjectForms(
    definition: IModelDefinition,
    context: IGoTypeContext,
  ): IGoDeclaredForm[] {
    const { name, properties } = definition;
    const sides = this.listSides(definition);
    const hasResponseForm = sides.includes(ModelWireUse.response);
    return sides.map((position) =>
      position === ModelWireUse.response
        ? { names: this.listResponseStructNames(name, name, properties, context), position }
        : {
            names: [
              this.goTypeService.toParamFormName(name, context),
              ...(hasResponseForm
                ? []
                : this.listInlineEnumNames(listRequestProperties(properties), name, context)),
            ],
            position,
          },
    );
  }

  /** Lists the sides a model is written for: `response` unless requests alone use it, `request` unless responses alone do. */
  private listSides({ wireUse }: IModelDefinition): ModelWireUse[] {
    return [
      ...(wireUse === ModelWireUse.request ? [] : [ModelWireUse.response]),
      ...(wireUse === ModelWireUse.response ? [] : [ModelWireUse.request]),
    ];
  }

  /**
   * Lists the forms v1 writes for a method: its params struct with its inline enums, and its own
   * response struct with what that nests.
   *
   * @param resource - the method's resource.
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns its forms; none for a method with neither.
   */
  listMethodForms(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IGoDeclaredForm[] {
    const fields = listV1ParamsFields(method);
    const paramsName = this.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      context.namingContext,
    );
    const response = this.v1TypeService.v1InlineObjectService.toMethodResponse(method, context);
    return [
      ...(hasParamsStruct(method, GoSurface.v1)
        ? [
            {
              names: [paramsName, ...this.listInlineEnumNames(fields, paramsName, context)],
              position: ModelWireUse.request,
            },
          ]
        : []),
      ...(response === null
        ? []
        : [
            {
              names: this.listResponseStructNames(
                response.name,
                response.name,
                response.type.properties,
                context,
              ),
              position: ModelWireUse.response,
            },
          ]),
    ];
  }

  /**
   * Names a response struct and what it nests, as `V1StructService.renderResponseStruct` writes it:
   * per response property, an inline enum with its constants, an inline object (recursively) or an
   * inline union.
   */
  private listResponseStructNames(
    name: string,
    ownerName: string,
    properties: readonly IPropertyModel[],
    context: IGoTypeContext,
  ): string[] {
    return [
      name,
      ...listResponseProperties(properties).flatMap((property) =>
        this.listInlineTypeNames(property, ownerName, context),
      ),
    ];
  }

  /** Names the inline type one response property declares, as `V1StructService` renders it. */
  private listInlineTypeNames(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): string[] {
    const { type, wireName } = property;
    const inlineName = this.v1TypeService.toInlineTypeName(ownerName, wireName, context);
    if (type.kind === TypeReferenceKind.enum) {
      return this.listEnumNames(inlineName, type, context);
    }
    const inline = this.v1TypeService.v1InlineObjectService.toInlineObject(
      type,
      ownerName,
      wireName,
      context,
    );
    if (inline !== null) {
      return this.listResponseStructNames(
        inline.name,
        inline.ownerName,
        inline.type.properties,
        context,
      );
    }
    return type.kind === TypeReferenceKind.union
      ? [this.v1TypeService.toUnionName(inlineName, false)]
      : [];
  }

  /** Names the inline enums a params struct declares, each with its constants. */
  private listInlineEnumNames(
    fields: ReadonlyArray<IParameterModel | IPropertyModel>,
    ownerName: string,
    context: IGoTypeContext,
  ): string[] {
    return this.v1TypeService.v1InlineEnumService
      .listInlineEnums(fields, ownerName, context)
      .flatMap(({ enumName, type }) => this.listEnumNames(enumName, type, context));
  }

  /** Names an enum and its constants. */
  private listEnumNames(
    enumName: string,
    type: IEnumTypeReference,
    context: IGoTypeContext,
  ): string[] {
    return [enumName, ...(this.v1TypeService.toEnumConstantNames(type, enumName, context) ?? [])];
  }
}
