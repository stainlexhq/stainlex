import {
  type IMethodModel,
  type IParameterModel,
  type IPropertyModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  isV1DecodableType,
  toV1ElementsSetter,
  toV1FieldSetter,
} from '../constants/go-conformance-driver.constant.js';
import { argumentFaultLines } from '../constants/go-streaming.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import {
  findWholeBody,
  hasParamsStruct,
  listRequestProperties,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDriverFileParts } from '../interfaces/i-go-driver-file-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/**
 * Writes a driver case's params struct (M5 task 461; moved out of `GoDriverCallService` in M18 task
 * 1334): the struct, then the statement that sets each field from its argument, by its Go field
 * name, as the surface takes it.
 *
 * @remarks
 * - On v2 a field is decoded straight into its declared type: `param.Opt` reads JSON itself, and an
 *   absent key leaves it omitted.
 * - On v1 a field is set through the SDK's `F`, or `Null` for a JSON null; a field holding a model
 *   is set through `Raw`, since a v1 params struct cannot be decoded from JSON. Neither needs the
 *   field's type named, so no `param` package is imported.
 * - A v1 list sent whole (`findWholeBody`) is a bare list: decoded when its items decode, and else
 *   built element by element, each element's properties set as fields are (M18 task 1334).
 */
export class GoDriverParamsService {
  /**
   * @param parts - the writer's naming and type services.
   */
  constructor(private readonly parts: IGoDriverFileParts) {}

  /**
   * Writes the params struct, each field set from its argument, a composed model's in the params form
   * the struct embeds (M8 task 735).
   *
   * @param resource - the method's resource.
   * @param method - a written method.
   * @param fields - the params fields its struct holds on the surface.
   * @param context - the SDK model and the naming of its surface.
   * @returns the case's lines, none when the method takes no params.
   */
  buildBodyLines(
    resource: IGoWrittenResource,
    method: IMethodModel,
    fields: readonly IParameterModel[],
    context: IGoTypeContext,
  ): string[] {
    const { namingContext } = context;
    if (!hasParamsStruct(method, namingContext.surface)) {
      return [];
    }
    const composedSetters = this.parts.goTypeService.goComposedBodyService
      .listEmbeddedModels(method, context)
      .flatMap((embedded) =>
        embedded.fields.map((field) =>
          this.toFieldSetter(field, method, context, `body.${embedded.fieldName}`),
        ),
      );
    const typeName = this.parts.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      namingContext,
    );
    return [
      `\t\tbody := sdk.${typeName}{}`,
      ...[
        ...fields.map((parameter) => this.toFieldSetter(parameter, method, context, 'body')),
        ...composedSetters,
      ].flatMap((setter) => [`\t\tif ${setter}; err != nil {`, ...argumentFaultLines]),
    ];
  }

  /**
   * The statement that sets one field from its argument, as the surface takes it: decoded on v2;
   * on v1 by `toV1FieldSetter`, but a list or map sent whole (`findWholeBody`), bare, is decoded
   * when its items or values decode, and a list is else built element by element
   * (`toArrayBodySetter`).
   *
   * @param target - the struct that holds the field: `body`, or an embedded params form in it.
   * @throws UnwritableSdkModelException for a map of declared objects sent whole on v1, which no
   *   conformance fixture has: its values cannot be decoded from JSON (M18 task 1425).
   */
  private toFieldSetter(
    parameter: IParameterModel,
    method: IMethodModel,
    context: IGoTypeContext,
    target: string,
  ): string {
    const head = this.toSetterHead(parameter, parameter.name, ['call.Args', target], context);
    const { type } = parameter;
    if (context.namingContext.surface === GoSurface.v2) {
      return `_, err := decodeArg(${head})`;
    }
    if (parameter !== findWholeBody(method)) {
      return toV1FieldSetter(head, isV1DecodableType(type, context.model));
    }
    if (isV1DecodableType(type, context.model)) {
      return `_, err := decodeArg(${head})`;
    }
    if (type.kind !== TypeReferenceKind.array) {
      throw new UnwritableSdkModelException(goTarget, `a map body's values`, 'its driver setter');
    }
    return this.toArrayBodySetter(type.items, head, context);
  }

  /**
   * The v1 setter of a list of declared objects sent whole (M18 task 1334): each element is the
   * model's params form, each property set from the element's own argument as a field is.
   *
   * @throws UnwritableSdkModelException when the items are not a declared object model, which the
   *   shape finder lets through (a missed shape).
   */
  private toArrayBodySetter(items: TypeReference, head: string, context: IGoTypeContext): string {
    const definition =
      items.kind === TypeReferenceKind.model
        ? context.model.models.find(({ name }) => name === items.name)
        : undefined;
    if (definition?.nonObjectType !== null) {
      throw new UnwritableSdkModelException(goTarget, `a list body's items`, 'its driver setter');
    }
    const setters = listRequestProperties(definition.properties).map((property) =>
      toV1FieldSetter(
        this.toSetterHead(property, property.wireName, ['item', 'element'], context),
        isV1DecodableType(property.type, context.model),
      ),
    );
    const elementType = `sdk.${this.parts.goTypeService.toParamFormName(definition.name, context)}`;
    return toV1ElementsSetter(head, elementType, setters);
  }

  /**
   * A setter's leading arguments: the arguments read, the name, whether it is required and the
   * field's address, in the struct that holds it: the params struct, an embedded params form or a
   * list's element.
   */
  private toSetterHead(
    field: IParameterModel | IPropertyModel,
    snakeName: string,
    [args, target]: readonly [args: string, target: string],
    context: IGoTypeContext,
  ): string {
    const fieldName =
      context.namingContext.surface === GoSurface.v1
        ? this.parts.v1TypeService.toFieldName(snakeName, context)
        : this.parts.responseTypeService.toFieldName(snakeName, context);
    return `${args}, ${toGoStringLiteral(field.wireName)}, ${String(field.isRequired)}, &${target}.${fieldName}`;
  }
}
