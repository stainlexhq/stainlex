import {
  type IMethodModel,
  type IModelDefinition,
  type IPropertyModel,
  orderSchemaFields,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { joinGoDoc } from '../constants/go-deprecation.constant.js';
import { findRawBody } from '../constants/go-raw-content.constant.js';
import { goRootPackageScope, goTarget } from '../constants/go-target.constant.js';
import {
  findWholeBody,
  findWholeBodyModelName,
  hasParamsStruct,
  listParamsFields,
  listRequestProperties,
} from '../constants/go-written-scope.constant.js';
import {
  encodingMethodNames,
  promotedMethodNames,
  toParamsMethodLines,
  toStructMethodLines,
} from '../constants/go-params-methods.constant.js';
import {
  hasQueryBesideBody,
  toFieldEncoding,
  toMethodScope,
  toParamFormScope,
} from '../constants/go-params-scope.constant.js';
import {
  constantPrefix,
  listStructImports,
  orderParamsFields,
  toConstantValue,
  toDocumentedEnumType,
  toParamsFieldTag,
  toParamsStructFields,
  toRequiredFieldsLine,
} from '../constants/go-params-struct.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoParamStructParts } from '../interfaces/i-go-param-struct-parts.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import type { IGoStructField } from '../interfaces/i-go-struct-field.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/**
 * Writes the v2 params structs (tasks 448 and 449): a method's `<Resource><Method>Params`, and a
 * declared object model's params form, `<Model>Param`. Their field types are `ParamTypeService`'s.
 *
 * @remarks
 * - **The struct** is its fields in `orderParamsFields` order (`go-params-struct.constant.ts`), then the models
 *   its body composes, embedded (`GoComposedBodyService`, M8 task 735), then the embedded `paramObj`
 *   (H:volume.go:151-161@8dd4897), then its encoding's methods, then the inline enums it names, in
 *   field order (H:instancesnapshot.go:90-136@8dd4897).
 * - **The tags.** A JSON or multipart field is `json:"x"`; a query field is `query:"x"`, then
 *   `json:"-"` (H:volume.go:187-191@8dd4897). Every field but a bare primitive and a constant takes
 *   `,omitzero` (H:instancesnapshot.go:70@8dd4897); a required one `api:"required"`
 *   (H:instance.go:1811, 1830@8dd4897); a file `format:"binary"` last (H:build.go:247@8dd4897); a
 *   constant `default:"<value>"` and no `api` tag, documented as elidable
 *   (A:message.go:6613-6614@80df704).
 * - **The methods.** A JSON body has the shadow `MarshalJSON` and `UnmarshalJSON`
 *   (H:volume.go:163-169@8dd4897); the query string `URLQuery()`, returning an error, with the
 *   SDK's `query_settings` (H:volume.go:177-182@8dd4897); a multipart body `MarshalMultipart()`
 *   (H:build.go:279-295@8dd4897).
 * - **A params form** is documented with the model's description, then "The property X is
 *   required." or "The properties A, B are required.", naming the required fields in wire order
 *   (H:ingress.go:148, 206@8dd4897; A:betamessage.go:603-604, 1289, 1681-1682@80df704).
 */
export class ParamStructService {
  /**
   * @param parts - the type, naming, enum and source services.
   */
  constructor(private readonly parts: IGoParamStructParts) {}

  /**
   * Builds a method's params struct. A body held whole, as a model (`findWholeBodyModelName`) or a
   * list (`findWholeBody`, M18 task 1334, UNCONFIRMED on v2, U-43), is its one body field, named for the
   * model or the body parameter and marshalled as the body.
   *
   * @param resource - the method's resource.
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the struct, or `null` when the method has no params fields.
   */
  buildMethodParams(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IGoParamsStruct | null {
    if (!hasParamsStruct(method, GoSurface.v2)) {
      return null;
    }
    const typeName = this.parts.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      context.namingContext,
    );
    const wholeBodyName = findWholeBodyModelName(method) ?? findWholeBody(method)?.name ?? null;
    return {
      ...toMethodScope(method, typeName),
      typeName,
      docLines: [],
      isBesideRawBody: findRawBody(method) !== null,
      wholeBodyFieldName:
        wholeBodyName === null
          ? null
          : this.parts.responseTypeService.toFieldName(wholeBodyName, context),
      fields: toParamsStructFields(listParamsFields(method), findWholeBodyModelName(method)),
      embeddedTypeNames: this.parts.goTypeService.goComposedBodyService
        .listEmbeddedModels(method, context)
        .map((embedded) => embedded.typeName),
    };
  }

  /**
   * Builds a declared object model's params form.
   *
   * @param definition - a declared object model requests use, whose params form is written.
   * @param context - the SDK model and its naming.
   * @returns the struct.
   */
  buildParamForm(definition: IModelDefinition, context: IGoTypeContext): IGoParamsStruct {
    return this.buildStruct(
      {
        ...toParamFormScope(definition),
        typeName: this.parts.goTypeService.toParamFormName(definition.name),
        isBesideRawBody: false,
        wholeBodyFieldName: null,
        embeddedTypeNames: [],
      },
      definition.description,
      definition.properties,
      context,
    );
  }

  /**
   * Builds a params struct from properties: a params form, or an inline object's struct
   * (H:instance.go:1485-1648@8dd4897), documented with its description and its required fields.
   */
  private buildStruct(
    target: Omit<IGoParamsStruct, 'docLines' | 'fields'>,
    description: string | null,
    properties: readonly IPropertyModel[],
    context: IGoTypeContext,
  ): IGoParamsStruct {
    const fields = listRequestProperties(properties).map(
      ({ wireName, type, isRequired, description, deprecation }) => ({
        wireName,
        name: wireName,
        type,
        isRequired,
        description,
        deprecation,
        location: ParameterLocation.body,
      }),
    );
    const requiredNames = orderSchemaFields(fields, context.model.sortsSchemaProperties)
      .filter(({ isRequired }) => isRequired)
      .map(({ name }) => this.parts.responseTypeService.toFieldName(name, context));
    const doc = [description, toRequiredFieldsLine(requiredNames)].filter((part) => part !== null);
    return {
      ...target,
      docLines:
        doc.length === 0 ? [] : this.parts.goSourceService.wrapComment(doc.join('\n\n'), ''),
      fields,
    };
  }

  /**
   * Writes a params struct, its encoding's methods and the inline enums it declares.
   *
   * @param struct - a struct the shape finder let through.
   * @param context - the SDK.
   * @returns the declarations.
   */
  renderParamsStruct(struct: IGoParamsStruct, context: IGoTypeContext): string {
    const fields = orderParamsFields(struct.fields, context.model.sortsSchemaProperties, (field) =>
      this.requireFieldType(field, struct, context),
    );
    const methods = this.renderMethods(struct, context);
    const validatorLines =
      this.parts.paramTypeService.paramInlineObjectService.toFieldValidatorLines(struct);
    return [
      [
        ...struct.docLines,
        `type ${struct.typeName} struct {`,
        ...this.parts.goSourceService.renderStructFields(
          fields.map((field) => this.toStructField(field, struct, context)),
        ),
        ...struct.embeddedTypeNames.map((typeName) => `\t${typeName}`),
        '\tparamObj',
        '}',
        ...(methods.length === 0 ? [] : ['', ...methods]),
        ...(validatorLines.length === 0 ? [] : ['', ...validatorLines]),
      ].join('\n'),
      ...this.listInlineEnumFields(fields, struct, context).map((field) =>
        field.type.kind === TypeReferenceKind.enum
          ? this.parts.responseStructService.renderEnum(
              this.requireFieldType(field, struct, context),
              field.description,
              field.type,
              context,
            )
          : this.renderParamsStruct(this.buildInlineStruct(field, struct, context), context),
      ),
    ].join('\n\n');
  }

  /**
   * Lists the names a params struct declares, for the name-clash check: its type in the root
   * package; its fields, its encoding's methods and what `paramObj` promotes, on the type; and its
   * inline enums.
   *
   * @param struct - the struct.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names.
   */
  listParamsStructNames(
    struct: IGoParamsStruct,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    const { typeName } = struct;
    const members = [
      ...struct.fields.map(({ name }) => this.parts.responseTypeService.toFieldName(name, context)),
      ...encodingMethodNames[struct.encoding],
      ...(struct.isBesideRawBody ? encodingMethodNames[GoParamsEncoding.multipart] : []),
      ...(hasQueryBesideBody(struct) ? encodingMethodNames[GoParamsEncoding.query] : []),
      ...promotedMethodNames,
    ];
    return [
      { scope: goRootPackageScope, name: typeName, source },
      ...members.map((name) => ({ scope: `type ${typeName}`, name, source })),
      ...this.listInlineEnumFields(struct.fields, struct, context).flatMap((field) => {
        if (field.type.kind !== TypeReferenceKind.enum) {
          const nested = this.buildInlineStruct(field, struct, context);
          return this.listParamsStructNames(nested, context, `${source} field ${field.wireName}`);
        }
        const enumName = this.parts.paramTypeService.toParamsFieldType(field, struct, context);
        return enumName === null
          ? []
          : this.parts.responseDeclaredNameService.listEnumNames(
              enumName,
              field.type,
              context,
              `${source} field ${field.wireName}`,
            );
      }),
    ];
  }

  /**
   * The packages a params struct uses: its own (`listStructImports`), then its inline objects'
   * structs'.
   *
   * @param struct - a struct the shape finder let through.
   * @param context - the SDK.
   * @param modulePath - the SDK's module path.
   * @returns the import paths, unsorted.
   */
  listImports(struct: IGoParamsStruct, context: IGoTypeContext, modulePath: string): string[] {
    const goTypes = struct.fields.map((field) => this.requireFieldType(field, struct, context));
    return [
      ...listStructImports(struct, goTypes, modulePath),
      ...this.listInlineEnumFields(struct.fields, struct, context)
        .filter(({ type }) => type.kind !== TypeReferenceKind.enum)
        .flatMap((field) =>
          this.listImports(this.buildInlineStruct(field, struct, context), context, modulePath),
        ),
    ];
  }

  /**
   * The fields whose inline enums and inline objects' structs the struct declares after its methods,
   * in field order; an inline object's validated enum field (`string`) declares none.
   */
  private listInlineEnumFields(
    fields: readonly IGoParamsField[],
    struct: IGoParamsStruct,
    context: IGoTypeContext,
  ): IGoParamsField[] {
    const { paramTypeService } = this.parts;
    return struct.isDeclaringInlineEnums
      ? fields.filter((field) =>
          field.type.kind === TypeReferenceKind.enum
            ? !struct.isInlineObject &&
              paramTypeService.toParamsFieldType(field, struct, context) !== null
            : paramTypeService.paramInlineObjectService.findInlineObject(field, struct, context) !==
              null,
        )
      : [];
  }

  /**
   * The struct of an inline object field (`ParamInlineObjectService` named and admitted it): its
   * fields are the object's request properties, its scope the field's struct's with itself as the
   * owner. A list item's or map value's struct does not take the field's description, which stays
   * on the field (`MessageBatchNewParamsRequest`, A:messagebatch.go:491-493, 505-506@80df704;
   * `InstanceNewParamsCredential`, H:instance.go:1440-1444, 1485-1486@8dd4897).
   */
  private buildInlineStruct(
    field: IGoParamsField,
    struct: IGoParamsStruct,
    context: IGoTypeContext,
  ): IGoParamsStruct {
    const inlineObject = this.parts.paramTypeService.paramInlineObjectService.findInlineObject(
      field,
      struct,
      context,
    );
    if (inlineObject === null) {
      throw new UnwritableSdkModelException(goTarget, `field ${field.wireName}`, 'its type');
    }
    const target = {
      ...struct,
      typeName: inlineObject.name,
      inlineEnumOwner: inlineObject.name,
      isInlineObject: true,
      isBesideRawBody: false,
      wholeBodyFieldName: null,
      embeddedTypeNames: [],
    };
    const description = inlineObject.typePrefix === '' ? field.description : null;
    return this.buildStruct(target, description, inlineObject.type.properties, context);
  }

  /** A params field: its name, its type, its tags and its doc. */
  private toStructField(
    field: IGoParamsField,
    struct: IGoParamsStruct,
    context: IGoTypeContext,
  ): IGoStructField {
    const goType = this.requireFieldType(field, struct, context);
    const fieldName = this.parts.responseTypeService.toFieldName(field.name, context);
    if (fieldName === struct.wholeBodyFieldName) {
      return { description: null, cells: [fieldName, goType] };
    }
    const enumValues = this.parts.responseStructService.listEnumValues(
      toDocumentedEnumType(field.type),
      context,
    );
    const isConstant = goType.startsWith(constantPrefix);
    const valueLine = isConstant
      ? `This field can be elided, and will marshal its zero value as ${toGoStringLiteral(toConstantValue(field))}.`
      : null;
    const enumLine =
      enumValues.length === 0
        ? null
        : `Any of ${enumValues.map((value) => toGoStringLiteral(value)).join(', ')}.`;
    return {
      description: joinGoDoc([field.description, valueLine ?? enumLine], field.deprecation),
      cells: [
        fieldName,
        goType,
        toParamsFieldTag(
          field,
          goType,
          toFieldEncoding(field.location, struct.encoding),
          this.parts.goTypeService.toFormatTag(field.type),
        ),
      ],
    };
  }

  /**
   * A params struct's methods (`toStructMethodLines`), with its `URLQuery` documented as gofmt wraps
   * it (H:volume.go:171-183@8dd4897).
   */
  private renderMethods(struct: IGoParamsStruct, context: IGoTypeContext): string[] {
    const { typeName } = struct;
    const urlQueryLines = [
      ...this.parts.goSourceService.wrapComment(
        `URLQuery serializes [${typeName}]'s query parameters as \`url.Values\`.`,
        '',
      ),
      ...toParamsMethodLines(typeName, GoParamsEncoding.query, context.model.querySettings),
    ];
    return toStructMethodLines(struct, context.model.querySettings, urlQueryLines);
  }

  /**
   * A field's Go type.
   *
   * @throws UnwritableSdkModelException when v2 does not write it (a missed shape).
   */
  private requireFieldType(
    field: IGoParamsField,
    struct: IGoParamsStruct,
    context: IGoTypeContext,
  ): string {
    const goType = this.parts.paramTypeService.toParamsFieldType(field, struct, context);
    if (goType === null) {
      throw new UnwritableSdkModelException(goTarget, `field ${field.wireName}`, 'its type');
    }
    return goType;
  }
}
