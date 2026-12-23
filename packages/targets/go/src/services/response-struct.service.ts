import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IPropertyModel,
  ModelWireUse,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { joinGoDoc } from '../constants/go-deprecation.constant.js';
import { orderGoFields } from '../constants/go-field-order.constant.js';
import { goRootPackageScope, goTarget } from '../constants/go-target.constant.js';
import { listResponseProperties } from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral, toGoStructTag } from '../constants/go-string-literal.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoStructField } from '../interfaces/i-go-struct-field.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoSourceService } from './go-source.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';
import type { UnionService } from './union.service.js';

/** The fields a response struct's `JSON` metadata adds to one per field (H:ingress.go:95-104@8dd4897). */
const metadataExtraNames: readonly string[] = ['ExtraFields', 'raw'];

/** The methods every response struct declares besides its fields (H:ingress.go:95-110@8dd4897). */
const structMethodNames: readonly string[] = ['JSON', 'RawJSON', 'UnmarshalJSON'];

/**
 * Writes a v2 response struct and the string enums of the v2 surface (task 448).
 *
 * @remarks
 * - **The struct** (H:ingress.go:84-110@8dd4897): fields in `orderGoFields` order, each tagged
 *   `json:"x"` then `api:"required"`, else `api:"nullable"`, else nothing; then the trailing `JSON`
 *   struct of one `respjson.Field` per field, `ExtraFields` and `raw`; then `RawJSON` and
 *   `UnmarshalJSON`. A required field the spec also makes nullable is tagged `api:"required"`: A's
 *   pinned spec lists `stop_reason`, `stop_sequence`, `stop_details` and `container` in `Message`'s
 *   `required`, each `anyOf [..., null]` (anthropic-04225437-openapi.yml:11452-11491), and A tags all
 *   four `api:"required"` (A:message.go:3341-3407@80df704). No H or A field carries
 *   `api:"required,nullable"`, the v1 form.
 * - **A constant field** has no `api` tag and a `default` tag with its value
 *   (`Type constant.Text \`json:"type" default:"text"\``, A:message.go:5342@80df704).
 * - **An enum field's doc** ends with `Any of "a", "b".` after a blank comment line, or is that line
 *   alone (H:build.go:116-118, health.go:44@8dd4897).
 * - **`ToParam`** follows a model also used in requests (H:ingress.go:139-146@8dd4897); its params
 *   form is `ParamStructService`'s.
 * - **An enum** is its type, documented with its property's or model's description, and a `const`
 *   block of its values, with no `IsKnown` (H:image.go:137-146, build.go:233-243@8dd4897). An
 *   inline enum follows its model's methods (and `ToParam`, H:instance.go:428-445@8dd4897); a
 *   declared one takes its place in model order (`BuildStatus`, H:build.go:233@8dd4897).
 */
export class ResponseStructService {
  /**
   * @param responseTypeService - writes the field types and names the fields.
   * @param goTypeService - names enum constants and params forms.
   * @param unionService - writes a field's inline union.
   * @param goSourceService - aligns and wraps as gofmt does.
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly unionService: UnionService,
    private readonly goSourceService: GoSourceService,
  ) {}

  /**
   * Writes a declared object model's response struct, its `RawJSON` and `UnmarshalJSON`, its
   * `ToParam` when requests use it too, then its inline enums and unions in field order.
   *
   * @param definition - a declared object model v2 writes, used in responses.
   * @param context - the SDK.
   * @returns the declarations.
   */
  renderModel(definition: IModelDefinition, context: IGoSdkContext): string {
    const [struct = '', ...inlineTypes] = this.renderStruct(
      definition.name,
      definition.description,
      definition.properties,
      context,
    );
    const toParam =
      definition.wireUse === ModelWireUse.both ? [this.renderToParam(definition.name)] : [];
    return [struct, ...toParam, ...inlineTypes].join('\n\n');
  }

  /**
   * Writes a response struct: a declared model's, an inline object's (H:instance.go:786-818@8dd4897)
   * or a method's own (`HealthCheckResponse`, H:health.go:43-64@8dd4897), then the inline types its
   * fields name, in field order; a model's `ToParam` goes between them.
   *
   * @param name - the struct's type name.
   * @param description - its doc, or `null`.
   * @param declared - its properties.
   * @param context - the SDK.
   * @returns the struct, then each inline type.
   */
  renderStruct(
    name: string,
    description: string | null,
    declared: readonly IPropertyModel[],
    context: IGoSdkContext,
  ): string[] {
    const properties = orderGoFields(listResponseProperties(declared));
    const metadataRows = [
      ...properties.map(({ wireName }) => [this.toFieldName(wireName, context), 'respjson.Field']),
      ['ExtraFields', 'map[string]respjson.Field'],
      ['raw', 'string'],
    ];
    return [
      [
        ...(description === null ? [] : this.goSourceService.wrapComment(description, '')),
        `type ${name} struct {`,
        ...this.goSourceService.renderStructFields(
          properties.map((property) => this.toResponseField(property, name, context)),
        ),
        '\t// JSON contains metadata for fields, check presence with [respjson.Field.Valid].',
        '\tJSON struct {',
        ...this.goSourceService.alignColumns(metadataRows, '\t\t'),
        '\t} `json:"-"`',
        '}',
        '',
        '// Returns the unmodified JSON received from the API',
        `func (r ${name}) RawJSON() string { return r.JSON.raw }`,
        `func (r *${name}) UnmarshalJSON(data []byte) error {`,
        '\treturn apijson.UnmarshalRoot(data, r)',
        '}',
      ].join('\n'),
      ...this.listInlineTypes(properties, name, context),
    ];
  }

  /**
   * Writes a declared string enum model.
   *
   * @param definition - a declared enum model v2 writes.
   * @param context - the SDK model and its naming.
   * @returns the declarations.
   * @throws UnwritableSdkModelException when v2 does not write it (a missed shape).
   */
  renderEnumModel(definition: IModelDefinition, context: IGoTypeContext): string {
    return this.renderEnum(
      definition.name,
      definition.description,
      this.requireEnum(definition.nonObjectType, definition.name),
      context,
    );
  }

  /**
   * Writes a declared open enum model: an alias of `string`, then a `const` block of its values,
   * each deprecated one under its `Deprecated:` comment; no `Any of` line, as A has none.
   *
   * @param definition - a declared open enum model v2 writes.
   * @param context - the SDK model and its naming.
   * @returns the declarations.
   * @throws UnwritableSdkModelException when v2 does not write it (a missed shape).
   */
  renderOpenEnumModel(definition: IModelDefinition, context: IGoTypeContext): string {
    const { name, description } = definition;
    const enumType = this.goTypeService.toOpenEnum(definition, context);
    const names =
      enumType === null ? null : this.goTypeService.toEnumConstantNames(enumType, name, context);
    if (enumType === null || names === null) {
      throw new UnwritableSdkModelException(goTarget, `enum ${name}`, 'its values');
    }
    return [
      ...(description === null ? [] : this.goSourceService.wrapComment(description, '')),
      `type ${name} = string`,
      '',
      'const (',
      ...this.goSourceService.renderStructFields(
        enumType.members.map((member, index) => ({
          // A deprecated constant's comment, `Deprecated:` and its message (A:message.go:4054@80df704).
          description: member.deprecation === null ? null : `Deprecated: ${member.deprecation}`,
          cells: [names[index] ?? '', name, `= ${toGoStringLiteral(String(member.value))}`],
        })),
      ),
      ')',
    ].join('\n');
  }

  /**
   * Lists the names a declared open enum model declares in the root package: its alias and its
   * constants.
   *
   * @param definition - a declared open enum model v2 writes.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names.
   */
  listOpenEnumNames(
    definition: IModelDefinition,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    const enumType = this.goTypeService.toOpenEnum(definition, context);
    return enumType === null ? [] : this.listEnumNames(definition.name, enumType, context, source);
  }

  /**
   * Lists the names a declared object model's response struct declares, for the name-clash check:
   * its type in the root package; its fields, `JSON`, `RawJSON`, `UnmarshalJSON` and (when requests
   * use it too) `ToParam` on the type; the `JSON` metadata struct's fields, one per field plus
   * `ExtraFields` and `raw`, in a scope of its own; and its inline enums and unions.
   *
   * @param definition - a declared object model v2 writes, used in responses.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listStructNames(definition: IModelDefinition, context: IGoTypeContext): IGoDeclaredName[] {
    const { name } = definition;
    const source = `model ${name}`;
    return [
      ...this.listResponseStructNames(name, definition.properties, source, context),
      ...(definition.wireUse === ModelWireUse.both
        ? [{ scope: `type ${name}`, name: 'ToParam', source }]
        : []),
    ];
  }

  /**
   * The names one response struct declares, a model's, an inline object's or a method's own: its
   * type, its fields and methods, its `JSON` metadata struct's fields and its inline types
   * (`listStructNames`).
   *
   * @param name - the struct's type name.
   * @param allProperties - its properties, request-only ones included.
   * @param source - what declares it, for the description.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listResponseStructNames(
    name: string,
    allProperties: readonly IPropertyModel[],
    source: string,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const properties = listResponseProperties(allProperties);
    const fieldNames = properties.map(({ wireName }) => this.toFieldName(wireName, context));
    return [
      { scope: goRootPackageScope, name, source },
      ...[...fieldNames, ...structMethodNames].map((member) => ({
        scope: `type ${name}`,
        name: member,
        source,
      })),
      ...[...fieldNames, ...metadataExtraNames].map((member) => ({
        scope: `type ${name}.JSON`,
        name: member,
        source,
      })),
      ...properties.flatMap((property) => this.listInlineTypeNames(property, name, context)),
    ];
  }

  /**
   * The names a field's written inline enum, union or object declares; an inline object's struct
   * declares a model's members (B1 review, finding 1).
   */
  private listInlineTypeNames(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { type, wireName } = property;
    const isWritten =
      this.responseTypeService.toResponseFieldType(property, ownerName, context) !== null;
    const inlineName = `${ownerName}${this.toFieldName(wireName, context)}`;
    const source = `model ${ownerName} property ${wireName}`;
    if (isWritten && type.kind === TypeReferenceKind.enum) {
      return this.listEnumNames(inlineName, type, context, source);
    }
    if (isWritten && type.kind === TypeReferenceKind.object && type.additionalProperties === null) {
      return this.listResponseStructNames(inlineName, type.properties, source, context);
    }
    return isWritten && type.kind === TypeReferenceKind.union
      ? this.unionService.listUnionNames(`${inlineName}Union`, type, context, source)
      : [];
  }

  /**
   * Lists the names an enum declares in the root package: its type and its constants.
   *
   * @param typeName - the enum's type name.
   * @param type - the enum.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names.
   */
  listEnumNames(
    typeName: string,
    type: IEnumTypeReference,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    return [
      typeName,
      ...(this.goTypeService.toEnumConstantNames(type, typeName, context) ?? []),
    ].map((name) => ({ scope: goRootPackageScope, name, source }));
  }

  /**
   * The names a declared enum, open enum or union model declares; none for a model v2 does not write
   * (moved from `NameCollisionService` in task 636 B3, unchanged).
   *
   * @param definition - a declared model that is not an object.
   * @param kind - what v2 writes it as, or `null`.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listNonObjectModelNames(
    definition: IModelDefinition,
    kind: GoModelKind | null,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const type = definition.nonObjectType;
    const source = `model ${definition.name}`;
    if (kind === GoModelKind.openEnum) {
      return this.listOpenEnumNames(definition, context, source);
    }
    if (kind === GoModelKind.enum && type?.kind === TypeReferenceKind.enum) {
      return this.listEnumNames(definition.name, type, context, source);
    }
    return kind === GoModelKind.union && type?.kind === TypeReferenceKind.union
      ? this.unionService.listUnionNames(`${definition.name}Union`, type, context, source)
      : [];
  }

  /** `ToParam`: the raw JSON passed through `param.Override` (H:ingress.go:139-146@8dd4897). */
  private renderToParam(name: string): string {
    const paramName = this.goTypeService.toParamFormName(name);
    return [
      ...this.goSourceService.wrapComment(
        `ToParam converts this ${name} to a ${paramName}.\n\nWarning: the fields of the param type will not be present. ToParam should only be used at the last possible moment before sending a request. Test for this with ${paramName}.Overrides()`,
        '',
      ),
      `func (r ${name}) ToParam() ${paramName} {`,
      `\treturn param.Override[${paramName}](json.RawMessage(r.RawJSON()))`,
      '}',
    ].join('\n');
  }

  /**
   * The inline enums and unions of a struct's fields, in field order, after its methods
   * (`WebSearchToolResultBlockCallerUnion` then `…ContentUnion`, A:message.go:8811-8946@80df704).
   */
  private listInlineTypes(
    properties: readonly IPropertyModel[],
    ownerName: string,
    context: IGoSdkContext,
  ): string[] {
    return properties.flatMap(({ type, wireName, description }) => {
      const inlineName = `${ownerName}${this.toFieldName(wireName, context)}`;
      if (type.kind === TypeReferenceKind.enum) {
        return [this.renderEnum(inlineName, description, type, context)];
      }
      if (type.kind === TypeReferenceKind.object && type.additionalProperties === null) {
        return this.renderStruct(inlineName, description, type.properties, context);
      }
      return type.kind === TypeReferenceKind.union
        ? [this.unionService.renderUnion(`${inlineName}Union`, type, context)]
        : [];
    });
  }

  /**
   * Writes an enum's type, documented with the description, and its `const` block; a params
   * struct's inline enums are written the same way (H:instancesnapshot.go:115-136@8dd4897).
   *
   * @param typeName - the enum's type name.
   * @param description - its doc, or `null`.
   * @param type - the enum.
   * @param context - the SDK model and its naming.
   * @returns the declarations.
   * @throws UnwritableSdkModelException when v2 cannot name its constants (a missed shape).
   */
  renderEnum(
    typeName: string,
    description: string | null,
    type: IEnumTypeReference,
    context: IGoTypeContext,
  ): string {
    const names = this.goTypeService.toEnumConstantNames(type, typeName, context);
    if (names === null) {
      throw new UnwritableSdkModelException(goTarget, `enum ${typeName}`, 'its values');
    }
    const rows = names.map((name, index) => [
      name,
      typeName,
      `= ${toGoStringLiteral(String(type.members[index]?.value))}`,
    ]);
    return [
      ...(description === null ? [] : this.goSourceService.wrapComment(description, '')),
      `type ${typeName} string`,
      '',
      'const (',
      ...this.goSourceService.alignColumns(rows, '\t'),
      ')',
    ].join('\n');
  }

  /** A response field: its name, type and tags, and its doc with an enum's values. */
  private toResponseField(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoStructField {
    const { type, wireName } = property;
    const goType = this.responseTypeService.toResponseFieldType(property, ownerName, context);
    if (goType === null) {
      throw new UnwritableSdkModelException(goTarget, `property ${wireName}`, 'its type');
    }
    const enumValues = this.listEnumValues(type, context);
    const valueLine =
      enumValues.length === 0
        ? null
        : `Any of ${enumValues.map((value) => toGoStringLiteral(value)).join(', ')}.`;
    return {
      description: joinGoDoc([property.description, valueLine], property.deprecation),
      cells: [this.toFieldName(wireName, context), goType, this.toTag(property)],
    };
  }

  /** A field's tags: a constant's `default`, else the `api` flag and a format's tag (H:build.go:115, 123, 214@8dd4897). */
  private toTag({ type, wireName, isRequired }: IPropertyModel): string {
    const name = toGoStringLiteral(wireName);
    if (type.kind === TypeReferenceKind.constant) {
      return toGoStructTag(`json:${name} default:${toGoStringLiteral(String(type.value))}`);
    }
    const format = this.goTypeService.toFormatTag(type);
    if (isRequired) {
      return toGoStructTag(`json:${name} api:"required"${format}`);
    }
    return toGoStructTag(`json:${name}${type.isNullable ? ' api:"nullable"' : ''}${format}`);
  }

  /**
   * Lists the values an enum field documents: an inline enum's or a declared enum model's.
   *
   * @param type - a response or params field's type.
   * @param context - the SDK model and its naming.
   * @returns the values, none for a field that is not an enum.
   */
  listEnumValues(type: TypeReference, context: IGoTypeContext): string[] {
    const enumType =
      type.kind === TypeReferenceKind.model
        ? this.responseTypeService.findModel(type.name, context)?.nonObjectType
        : type;
    return enumType?.kind === TypeReferenceKind.enum
      ? enumType.members.map(({ value }) => String(value))
      : [];
  }

  /** The enum a declared enum model is. */
  private requireEnum(type: TypeReference | null, name: string): IEnumTypeReference {
    if (type?.kind !== TypeReferenceKind.enum) {
      throw new UnwritableSdkModelException(goTarget, `model ${name}`, 'its enum');
    }
    return type;
  }

  /** A field's Go name. */
  private toFieldName(wireName: string, context: IGoTypeContext): string {
    return this.responseTypeService.toFieldName(wireName, context);
  }
}
