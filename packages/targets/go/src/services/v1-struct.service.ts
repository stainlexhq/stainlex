import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { listWrittenVariants } from '../constants/go-v1-union-scope.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { listResponseProperties } from '../constants/go-written-scope.constant.js';
import { joinGoDoc } from '../constants/go-deprecation.constant.js';
import { hasQueryBesideBody } from '../constants/go-params-scope.constant.js';
import {
  orderParamsFieldsHeadersLast,
  toV1MarshalJsonMethod,
  toV1MultipartMethodLines,
  toV1ParamsFieldParts,
  toV1UrlQueryMethodLines,
} from '../constants/go-params-methods.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoValueKeyword } from '../enums/go-value-keyword.enum.js';
import type { IGoStructFieldDeclaration } from '../interfaces/i-go-struct-field-declaration.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoV1ResponseStruct } from '../interfaces/i-go-v1-response-struct.js';
import type { IGoV1ParamsStruct } from '../interfaces/i-go-v1-params-struct.js';
import type { IGoV1Union } from '../interfaces/i-go-v1-union.js';
import type { GoSourceRenderer } from './go-source-renderer.service.js';
import type { GoSourceService } from './go-source.service.js';
import type { V1TypeService } from './v1-type.service.js';
import type { V1UnionService } from './v1-union.service.js';

/** A type name's leading capitals, which its metadata struct's name lower-cases. */
const leadingCapitalsPattern = /^[A-Z]+/;

/** A lower-case letter. */
const lowerCasePattern = /[a-z]/;

/**
 * Writes the v1 surface's declarations: response structs with their `xxxJSON` metadata, a method's
 * params struct of `param.Field[T]`, and string enums with `IsKnown()`.
 *
 * @remarks
 * - **A response struct** (O:agency.go:94-131@f279718): fields in the SDK model's order; tags
 *   `json:"x"` plus `api:"required"`, `api:"nullable"` or `api:"required,nullable"`, then a
 *   `format` tag (L:account.go:129-131@008aeaf); then
 *   `JSON xxxJSON` tagged `json:"-"`. The metadata struct holds one `apijson.Field` per field,
 *   `raw` and `ExtraFields`, under a doc comment naming the struct; `UnmarshalJSON` (pointer
 *   receiver, named `err`) and `RawJSON` (on the metadata, value receiver) follow.
 * - **A params struct** (L:card.go:1181-1329@008aeaf): the same order, every field `param.Field[T]`
 *   with `json:"x"`, `api:"required"` when required and a `format` tag (L:card.go:1203@008aeaf),
 *   and `MarshalJSON` through `apijson.MarshalRoot`. A declared object model's params form,
 *   `<Model>Param`, is the same, under the model's description; it follows the model's response
 *   declarations when it has them (L:authrulev2.go:238-461@008aeaf), and its inline enums
 *   otherwise (L:accountholder.go:701-840@008aeaf).
 * - **An enum** (O:reportproblemwithstop.go:73-90@f279718): its doc comment, `type T string`, the
 *   constants in member order, and `IsKnown()` listing them all in one `case`.
 * - An inline enum or union follows its owner's declarations, in field order
 *   (O:reportproblemwithstop.go:51-90@f279718, L:card.go:944-988@008aeaf).
 */
export class V1StructService {
  /**
   * @param v1TypeService - writes each field's type and names inline types.
   * @param v1UnionService - writes inline unions and model markers.
   * @param goSourceRenderer - lays out structs and const blocks as gofmt does.
   * @param goSourceService - wraps doc comments as gofmt leaves them.
   */
  constructor(
    private readonly v1TypeService: V1TypeService,
    private readonly v1UnionService: V1UnionService,
    private readonly goSourceRenderer: GoSourceRenderer,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes a declared object model: its struct, metadata, methods, the markers of the unions it
   * satisfies, then its inline enums and unions. Its fields are `listResponseProperties`.
   *
   * @param definition - a model v1 writes as a struct.
   * @param markerUnionNames - the unions it is a variant of, in model order.
   * @param context - the SDK model and its naming.
   * @returns the declarations, without a trailing newline.
   */
  renderModel(
    definition: IModelDefinition,
    markerUnionNames: readonly string[],
    context: IGoTypeContext,
  ): string {
    const { name, description, properties } = definition;
    return this.renderResponseStruct(
      { name, ownerName: name, description, properties, markerUnionNames, embeddedTypeName: null },
      context,
    );
  }

  /**
   * Writes a response struct, a declared model's, an inline object's or a method's own (task 636
   * B3-v1): its struct, with an embedded model after the `JSON` field (O:agency.go:49-53@f279718),
   * metadata, methods, the markers of the unions it satisfies, then its inline enums, unions and
   * objects, depth first, in field order (O:shared/shared.go:116-402@f279718).
   *
   * @param struct - the struct's name, owner name, description, properties, markers and embed.
   * @param context - the SDK model and its naming.
   * @returns the declarations, without a trailing newline.
   */
  renderResponseStruct(struct: IGoV1ResponseStruct, context: IGoTypeContext): string {
    const { name, ownerName } = struct;
    const properties = listResponseProperties(struct.properties);
    const metadataName = this.toMetadataName(name);
    const fields = properties.map((property) => this.toResponseField(property, ownerName, context));
    return [
      this.goSourceRenderer.renderStruct({
        name,
        description: struct.description,
        fields: [
          ...fields,
          this.toField('JSON', metadataName, '`json:"-"`', null),
          ...(struct.embeddedTypeName === null
            ? []
            : [this.toField(struct.embeddedTypeName, '', null, null)]),
        ],
      }),
      this.renderMetadata(name, metadataName, properties, context),
      `func (r *${name}) UnmarshalJSON(data []byte) (err error) {\n\treturn apijson.UnmarshalRoot(data, r)\n}`,
      `func (r ${metadataName}) RawJSON() string {\n\treturn r.raw\n}`,
      ...struct.markerUnionNames.map((unionName) =>
        this.v1UnionService.renderModelMarker(name, unionName),
      ),
      ...properties.flatMap((property) => this.renderInlineTypes(property, ownerName, context)),
    ].join('\n\n');
  }

  /**
   * Writes a params struct, its `MarshalJSON` or `URLQuery`, both for query fields beside a JSON
   * body (M18 task 1420, UNCONFIRMED, U-39: v2's order, OG:conversations/item.go:838-852@a157b3db),
   * then its inline enums when it declares them, a list's items' too (`V1InlineEnumService.listInlineEnums`, 457-E). A struct of header
   * fields alone declares neither, as v2's declare none (A:betafile.go:229-233@80df704), since the
   * method sends `nil` in its place (M18 task 1331; UNCONFIRMED on v1, no pin has one). Its fields
   * come in `orderParamsFieldsHeadersLast` order.
   *
   * @param struct - the struct's name, description, fields and enum owner.
   * @param context - the SDK model and its naming.
   * @returns the declarations, without a trailing newline.
   */
  renderParams(struct: IGoV1ParamsStruct, context: IGoTypeContext): string {
    const { typeName, enumOwnerName, encoding, wholeBody } = struct;
    const { sortsSchemaProperties: isSorted } = context.model;
    const ordered = orderParamsFieldsHeadersLast(struct.fields, isSorted);
    const encoder =
      encoding === GoParamsEncoding.query
        ? this.renderUrlQuery(typeName, context)
        : toV1MarshalJsonMethod(
            typeName,
            wholeBody === null ? null : this.v1TypeService.toFieldName(wholeBody.name, context),
          );
    const inlineEnums = struct.declaresInlineEnums
      ? this.v1TypeService.v1InlineEnumService
          .listInlineEnums(ordered, enumOwnerName, context)
          .map(({ enumName, description, type }) =>
            this.renderEnum(enumName, description, type, context),
          )
      : [];
    return [
      this.goSourceRenderer.renderStruct({
        name: typeName,
        description: struct.description,
        fields: ordered.map((field) => this.toParamsField(field, struct, context)),
      }),
      ...(struct.isBesideRawBody ? [toV1MultipartMethodLines(typeName).join('\n')] : []),
      ...(encoding === GoParamsEncoding.headers ? [] : [encoder]),
      ...(hasQueryBesideBody(struct) ? [this.renderUrlQuery(typeName, context)] : []),
      ...inlineEnums,
    ].join('\n\n');
  }

  /**
   * A query params struct's `URLQuery`, which returns no error on v1, with the SDK's query settings
   * (O:arrivalanddeparture.go:764-771@f279718): comma and brackets when `query_settings` sets none
   * (design §3.0.3), the configured formats otherwise.
   */
  private renderUrlQuery(typeName: string, context: IGoTypeContext): string {
    return [
      ...this.goSourceService.wrapComment(
        `URLQuery serializes [${typeName}]'s query parameters as \`url.Values\`.`,
        '',
      ),
      ...toV1UrlQueryMethodLines(typeName, context.model.querySettings),
    ].join('\n');
  }

  /**
   * Writes a string enum: its type, constants and `IsKnown()`.
   *
   * @param enumName - the type's name.
   * @param description - its doc comment's text, or `null`.
   * @param type - the enum.
   * @param context - the SDK model and its naming.
   * @returns the declarations, without a trailing newline.
   * @throws UnwritableSdkModelException when v1 cannot write the enum (a missed shape).
   */
  renderEnum(
    enumName: string,
    description: string | null,
    type: IEnumTypeReference,
    context: IGoTypeContext,
  ): string {
    const names = this.v1TypeService.toEnumConstantNames(type, enumName, context);
    if (names === null) {
      throw new UnwritableSdkModelException(goTarget, `enum ${enumName}`, 'its values');
    }
    const docLines = description === null ? [] : this.goSourceService.wrapComment(description, '');
    const constants = this.goSourceRenderer.renderValueBlock({
      keyword: GoValueKeyword.const,
      description: null,
      entries: type.members.map(({ value }, index) => ({
        name: names[index] ?? '',
        type: enumName,
        value: toGoStringLiteral(String(value)),
        comment: null,
        description: null,
        blankLineBefore: false,
      })),
    });
    const isKnown = [
      `func (r ${enumName}) IsKnown() bool {`,
      '\tswitch r {',
      `\tcase ${names.join(', ')}:`,
      '\t\treturn true',
      '\t}',
      '\treturn false',
      '}',
    ].join('\n');
    return [...docLines, `type ${enumName} string`, '', constants, '', isKnown].join('\n');
  }

  /**
   * Lists the unions a model's properties declare inline, in field order.
   *
   * @param definition - a model v1 writes as a struct.
   * @param context - the SDK model and its naming.
   * @returns the response unions.
   */
  listInlineUnions(definition: IModelDefinition, context: IGoTypeContext): IGoV1Union[] {
    return listResponseProperties(definition.properties).flatMap((property) => {
      const union = this.toInlineUnion(property, definition.name, context);
      return union === null ? [] : [union];
    });
  }

  /** The metadata struct of a response struct (O:agency.go:108-123@f279718). */
  private renderMetadata(
    name: string,
    metadataName: string,
    properties: readonly IPropertyModel[],
    context: IGoTypeContext,
  ): string {
    return this.goSourceRenderer.renderStruct({
      name: metadataName,
      description: `${metadataName} contains the JSON metadata for the struct [${name}]`,
      fields: [
        ...properties.map(({ wireName }) =>
          this.toField(
            this.v1TypeService.toFieldName(wireName, context),
            'apijson.Field',
            null,
            null,
          ),
        ),
        this.toField('raw', 'string', null, null),
        this.toField('ExtraFields', 'map[string]apijson.Field', null, null),
      ],
    });
  }

  /** The inline enum, object or union a response property declares, after its owner. */
  private renderInlineTypes(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): string[] {
    const { type, wireName, description } = property;
    if (type.kind === TypeReferenceKind.enum) {
      const enumName = this.v1TypeService.toInlineTypeName(ownerName, wireName, context);
      return [this.renderEnum(enumName, description, type, context)];
    }
    const inline = this.v1TypeService.v1InlineObjectService.toInlineObject(
      type,
      ownerName,
      wireName,
      context,
    );
    if (inline !== null) {
      const { name, type: objectType } = inline;
      return [
        this.renderResponseStruct(
          {
            name,
            ownerName: inline.ownerName,
            description: objectType.description,
            properties: objectType.properties,
            markerUnionNames: [],
            embeddedTypeName: null,
          },
          context,
        ),
      ];
    }
    const union = this.toInlineUnion(property, ownerName, context);
    return union === null ? [] : [this.v1UnionService.renderUnion(union)];
  }

  /** The response union a property declares inline, `<Owner><Property>Union` (L:card.go:971@008aeaf). */
  private toInlineUnion(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoV1Union | null {
    const { type, wireName, description } = property;
    if (type.kind !== TypeReferenceKind.union) {
      return null;
    }
    return {
      name: this.v1TypeService.toUnionName(
        this.v1TypeService.toInlineTypeName(ownerName, wireName, context),
        false,
      ),
      description,
      variants: listWrittenVariants(type),
      isParam: false,
    };
  }

  /** A response field (O:agency.go:95-105@f279718; L:account.go:131@008aeaf). */
  private toResponseField(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoStructFieldDeclaration {
    const { wireName, type, isRequired, description, deprecation } = property;
    const flags = [...(isRequired ? ['required'] : []), ...(type.isNullable ? ['nullable'] : [])];
    const apiTag = flags.length === 0 ? '' : ` api:"${flags.join(',')}"`;
    const goType = this.v1TypeService.toResponseType(type, ownerName, wireName, context);
    return this.toField(
      this.v1TypeService.toFieldName(wireName, context),
      this.requireType(goType, `property ${ownerName}.${wireName}`),
      toGoStructTag(
        `json:${toGoStringLiteral(wireName)}${apiTag}${this.v1TypeService.toFormatTag(type)}`,
      ),
      joinGoDoc([description], deprecation),
    );
  }

  /**
   * A params field (L:card.go:1197,1203,1303@008aeaf), `query:`-tagged in a query struct
   * (O:arrivalanddeparture.go:757@f279718), `header:`-tagged as a header (L:card.go:1324@008aeaf).
   */
  private toParamsField(
    field: IParameterModel | IPropertyModel,
    struct: IGoV1ParamsStruct,
    context: IGoTypeContext,
  ): IGoStructFieldDeclaration {
    const { enumOwnerName } = struct;
    const { type, wireName, description, deprecation } = field;
    const name = this.toSnakeName(field);
    const goType = this.requireType(
      this.v1TypeService.toParamsFieldType(type, enumOwnerName, name, context),
      `params field ${enumOwnerName}.${wireName}`,
    );
    const formatTag = this.v1TypeService.toFormatTag(type);
    const [fieldType, tag] = toV1ParamsFieldParts(field, goType, struct, formatTag);
    return this.toField(
      this.v1TypeService.toFieldName(name, context),
      fieldType,
      toGoStructTag(tag),
      joinGoDoc([description], deprecation),
    );
  }

  /** A field's snake_case name: a body field's own name, a property's wire name. */
  private toSnakeName(field: IParameterModel | IPropertyModel): string {
    return 'name' in field ? field.name : field.wireName;
  }

  /** One struct field for the renderer. */
  private toField(
    name: string,
    type: string,
    tag: string | null,
    description: string | null,
  ): IGoStructFieldDeclaration {
    return { name, type, tag, comment: null, description, blankLineBefore: false };
  }

  /**
   * A metadata struct's name: the type's name with its leading word lower-cased, then `JSON`; a
   * leading initialism is lower-cased whole but for a capital that starts the next word
   * (`kybBusinessEntityJSON`, L:accountholder.go:878@008aeaf; `achPaymentUpdateActionJSON`,
   * L:authrulev2.go:255@008aeaf; `apiStatusJSON`, L:lithic.go:15@008aeaf; `nonPCICardJSON`,
   * L:card.go:641@008aeaf).
   *
   * @param typeName - the struct's name.
   * @returns for example `cursorPageJSON`.
   */
  toMetadataName(typeName: string): string {
    const capitals = leadingCapitalsPattern.exec(typeName)?.[0] ?? '';
    const keepsLast =
      capitals.length > 1 && lowerCasePattern.test(typeName.charAt(capitals.length));
    const lowered = keepsLast
      ? `${capitals.slice(0, -1).toLowerCase()}${capitals.slice(-1)}`
      : capitals.toLowerCase();
    return `${lowered}${typeName.slice(capitals.length)}JSON`;
  }

  /**
   * The type the shape finder let through.
   *
   * @throws UnwritableSdkModelException when v1 cannot write it (a missed shape).
   */
  private requireType(goType: string | null, subject: string): string {
    if (goType === null) {
      throw new UnwritableSdkModelException(goTarget, subject, 'its type');
    }
    return goType;
  }
}
