import {
  type IEnumTypeReference,
  type IPropertyModel,
  orderSchemaFields,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type ITestValueEntry, type TestValue, TestValueKind } from '@stainlex/writer-kit';

import { toFormOwner } from '../constants/go-sample-owner.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { sharedPackageName } from '../constants/go-target.constant.js';
import { renderFieldRows } from '../constants/go-test-call-lines.constant.js';
import {
  goTestScalarTypes,
  isOfGoTestType,
  writeGoTestLiteral,
} from '../constants/go-test-literal.constant.js';
import { listRequestProperties } from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSampleField } from '../interfaces/i-go-sample-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSampleValueParts } from '../interfaces/i-go-sample-value-parts.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';

/** The Go types an unknown JSON value is held as: v2's `any` and v1's `interface{}`. */
const unknownTypes: ReadonlySet<string> = new Set(['any', 'interface{}']);

/** What precedes a list's items or a map's values in a Go type. */
const listPrefix = '[]';
const mapPrefix = 'map[string]';

/** The type inside a v1 field's `param.Field[…]` or a v2 field's `param.Opt[…]`. */
const wrappedTypePattern = /^param\.(?:Field|Opt)\[(.*)\]$/;

/** The package of a `$shared` model's Go name. */
const sharedNamePattern = new RegExp(`^${sharedPackageName}[.]`);

/** Writes a scalar as an untyped Go constant. */
const toPlainLiteral = (value: string | number | boolean): string =>
  typeof value === 'string' ? toGoStringLiteral(value) : String(value);

/** Writes a map entry: its quoted key, then its value. */
const toMapEntry = (key: string, text: string | IGoTestOmission): string | IGoTestOmission =>
  typeof text === 'string' ? `${toGoStringLiteral(key)}: ${text}` : text;

/** Joins a composite literal's elements on one line, or gives the first omission among them. */
const joinLiteral = (
  typeName: string,
  parts: ReadonlyArray<string | IGoTestOmission>,
): string | IGoTestOmission => {
  const omission = parts.find((part) => typeof part !== 'string');
  return omission ?? `${typeName}{${parts.join(', ')}}`;
};

/**
 * Writes the value of a params field of any shape in a Go sample (R-M, F36): a list literal, an enum's
 * constant, a params struct with its fields, nested ones too, on both surfaces.
 *
 * @remarks
 * - The field's Go type is the one the SDK declares (`V1TypeService` and `ParamTypeService`), and the value is
 *   written as that type, so a sample never holds a value its field does not take.
 * - A v1 value is wrapped in `F`, at every level (`param.Field[T]`); a v2 one is bare,
 *   an optional scalar in its `param.Opt` helper (`writeGoTestLiteral`). An element of a list or a map leaves
 *   out its type, as `gofmt -s` writes it.
 * - A v2 string constant is left out: its zero value sends it.
 * - What has no literal here (a formatted date, a union, a file inside a struct) is an omission with its reason.
 */
export class GoSampleValueService {
  /**
   * @param parts - the services that type, find and name fields and models.
   */
  constructor(private readonly parts: IGoSampleValueParts) {}

  /**
   * Writes a field's value.
   *
   * @param field - a params field, or a property of a model one holds.
   * @param value - its value.
   * @param owner - the struct that holds it.
   * @param context - the SDK.
   * @returns the expression and the SDK packages it imports, or why it is not written.
   */
  renderField(
    field: IGoSampleField,
    value: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): IGoTestArgument | IGoTestOmission {
    const expression = this.writeField(field, value, owner, context);
    return typeof expression === 'string'
      ? {
          expression,
          imports: expression.includes(`${sharedPackageName}.`)
            ? [`${context.modulePath}/${sharedPackageName}`]
            : [],
        }
      : expression;
  }

  /** Writes a field's value as the surface wraps it. */
  private writeField(
    field: IGoSampleField,
    value: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): string | IGoTestOmission {
    const fieldType = this.toFieldType(field, owner, context);
    if (fieldType === null) {
      return this.toOmission(field, 'a type the Go sample writer does not write');
    }
    const goType = wrappedTypePattern.exec(fieldType)?.[1] ?? fieldType;
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const isBare = isV1 ? field.isWholeBody === true : goType === fieldType;
    if (goTestScalarTypes.has(goType) && !isBare) {
      const scalar = this.readScalar(field, value, goType);
      return typeof scalar === 'object'
        ? scalar
        : writeGoTestLiteral(scalar, goType, context, false);
    }
    const written = this.writeTyped(goType, field, value, owner, context);
    if (typeof written !== 'string' || isBare) {
      return written;
    }
    const typeArgument = unknownTypes.has(goType) ? `[${goType}]` : '';
    return isV1
      ? `${context.packageName}.F${typeArgument}(${written})`
      : this.toOmission(field, `an optional ${goType}, which the Go sample writer does not write`);
  }

  /** The Go type the SDK declares a field with, or `null` for one it does not write. */
  private toFieldType(
    field: IGoSampleField,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): string | null {
    const { paramTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.toParamsFieldType(field.type, owner.enumOwnerName, field.name, context)
      : paramTypeService.toParamsFieldType(field, owner.scope, context);
  }

  /** Writes a value as a Go type that is not wrapped, with the type's name where Go needs it. */
  private writeTyped(
    goType: string,
    field: IGoSampleField,
    given: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): string | IGoTestOmission {
    const value = given.kind === TestValueKind.ambiguous ? given.value : given;
    if (value.kind === TestValueKind.omitted) {
      return this.toOmission(field, value.reason);
    }
    if (unknownTypes.has(goType)) {
      return this.writeUnknown(goType, field, value);
    }
    if (goTestScalarTypes.has(goType)) {
      const scalar = this.readScalar(field, value, goType);
      return typeof scalar === 'object' ? scalar : toPlainLiteral(scalar);
    }
    const isContainer = goType.startsWith(listPrefix) || goType.startsWith(mapPrefix);
    return isContainer
      ? this.writeContainer(goType, field, value, owner, context)
      : this.writeNamed(goType, field, value, context, owner);
  }

  /** Writes a list or a map, its elements without their type's name. */
  private writeContainer(
    goType: string,
    field: IGoSampleField,
    value: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): string | IGoTestOmission {
    const { type } = field;
    const isList = goType.startsWith(listPrefix);
    const elementType = goType.slice((isList ? listPrefix : mapPrefix).length);
    const element =
      type.kind === TypeReferenceKind.array
        ? type.items
        : this.parts.goTypeService.findMapValues(type);
    if (element === null || value.kind !== (isList ? TestValueKind.list : TestValueKind.object)) {
      return this.toOmission(field, `a value the sample has none of type ${goType} for`);
    }
    const elidedName = this.qualifyType(elementType, context);
    const write = (item: TestValue): string | IGoTestOmission => {
      const text = this.writeTyped(elementType, { ...field, type: element }, item, owner, context);
      return typeof text === 'string' && text.startsWith(`${elidedName}{`)
        ? text.slice(elidedName.length)
        : text;
    };
    const parts =
      value.kind === TestValueKind.list
        ? value.items.map(write)
        : value.entries.map((entry) => toMapEntry(entry.wireName, write(entry.value)));
    return joinLiteral(this.qualifyType(goType, context), parts);
  }

  /** Writes a value of a type the SDK names: an enum's constant, or a struct with its fields. */
  private writeNamed(
    goType: string,
    field: IGoSampleField,
    value: TestValue,
    context: IGoSdkContext,
    owner: IGoSampleOwner,
  ): string | IGoTestOmission {
    const { type } = field;
    const model =
      type.kind === TypeReferenceKind.model
        ? this.parts.goTypeService.findModel(type.name, context)
        : undefined;
    const valueType = model?.nonObjectType ?? type;
    if (value.kind === TestValueKind.scalar && typeof value.value === 'string') {
      return valueType.kind === TypeReferenceKind.enum
        ? this.writeEnum(goType, valueType, value.value, context)
        : this.writeOpenEnum(goType, field, value.value, context);
    }
    if (value.kind !== TestValueKind.object) {
      return this.toOmission(field, `a value the sample has none of type ${goType} for`);
    }
    if (model !== undefined && model.nonObjectType === null) {
      return this.writeStruct(goType, model.properties, value.entries, toFormOwner(model), context);
    }
    return type.kind === TypeReferenceKind.object
      ? this.writeStruct(
          goType,
          type.properties,
          value.entries,
          {
            enumOwnerName: goType,
            scope: { ...owner.scope, inlineEnumOwner: goType, isInlineObject: true },
          },
          context,
        )
      : this.toOmission(field, `a ${goType}, which the Go sample writer does not write`);
  }

  /** Writes a params struct's literal, a field a line: the fields the value has, in the struct's order. */
  private writeStruct(
    goType: string,
    properties: readonly IPropertyModel[],
    entries: readonly ITestValueEntry[],
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): string | IGoTestOmission {
    const isV2 = context.namingContext.surface === GoSurface.v2;
    const written = listRequestProperties(properties).filter(
      ({ type }) => !(isV2 && type.kind === TypeReferenceKind.constant),
    );
    const fields = orderSchemaFields(
      written.map((property) => ({
        ...property,
        name: property.wireName,
        location: ParameterLocation.body,
      })),
      context.model.sortsSchemaProperties,
    );
    const rows: string[][] = [];
    for (const field of fields) {
      const entry = entries.find(({ wireName }) => wireName === field.wireName);
      const text =
        entry === undefined
          ? this.toOmission(field, 'a required field with no value')
          : this.writeField(field, entry.value, owner, context);
      if (typeof text === 'string') {
        rows.push([`${this.toFieldName(field.name, context)}:`, `${text},`]);
      } else if (field.isRequired) {
        return text;
      }
    }
    const lines = renderFieldRows(rows, '\t', this.parts.goSourceService);
    const typeName = this.qualifyType(goType, context);
    return rows.length === 0 ? `${typeName}{}` : [`${typeName}{`, ...lines, '}'].join('\n');
  }

  /** Writes an enum's constant, or a conversion for a value it does not list. */
  private writeEnum(
    goType: string,
    type: IEnumTypeReference,
    value: string,
    context: IGoSdkContext,
  ): string {
    const localName = goType.replace(sharedNamePattern, '');
    const constants = this.parts.goTypeService.toEnumConstantNames(type, localName, context);
    const constant = constants?.[type.members.findIndex((member) => member.value === value)];
    return constant === undefined
      ? `${this.qualifyType(goType, context)}(${toGoStringLiteral(value)})`
      : this.qualifyType(
          goType.replace(localName, () => constant),
          context,
        );
  }

  /** Writes a v2 open enum's value: its type is an alias of `string`, so it takes the text as it is. */
  private writeOpenEnum(
    goType: string,
    field: IGoSampleField,
    value: string,
    context: IGoSdkContext,
  ): string | IGoTestOmission {
    const model =
      field.type.kind === TypeReferenceKind.model
        ? this.parts.goTypeService.findModel(field.type.name, context)
        : undefined;
    const isOpenEnum =
      model !== undefined && this.parts.goTypeService.toOpenEnum(model, context) !== null;
    return isOpenEnum
      ? toGoStringLiteral(value)
      : this.toOmission(field, `a ${goType}, which the Go sample writer does not write`);
  }

  /** Writes a JSON value of a field that takes any. */
  private writeUnknown(
    goType: string,
    field: IGoSampleField,
    given: TestValue,
  ): string | IGoTestOmission {
    const value = given.kind === TestValueKind.ambiguous ? given.value : given;
    const write = (item: TestValue): string | IGoTestOmission =>
      this.writeUnknown(goType, field, item);
    switch (value.kind) {
      case TestValueKind.scalar:
        return value.value === null ? 'nil' : toPlainLiteral(value.value);
      case TestValueKind.list:
        return joinLiteral(`${listPrefix}${goType}`, value.items.map(write));
      case TestValueKind.object:
        return joinLiteral(
          `${mapPrefix}${goType}`,
          value.entries.map((entry) => toMapEntry(entry.wireName, write(entry.value))),
        );
      case TestValueKind.omitted:
        return this.toOmission(field, value.reason);
      default:
        return this.toOmission(field, 'a file inside a JSON value');
    }
  }

  /** The value as a scalar of a Go type, or why it is none. */
  private readScalar(
    field: IGoSampleField,
    given: TestValue,
    goType: string,
  ): string | number | boolean | IGoTestOmission {
    const value = given.kind === TestValueKind.ambiguous ? given.value : given;
    if (value.kind === TestValueKind.omitted) {
      return this.toOmission(field, value.reason);
    }
    const scalar = value.kind === TestValueKind.scalar ? value.value : null;
    return isOfGoTestType(scalar, goType)
      ? scalar
      : this.toOmission(field, `a value the sample has none of type ${goType} for`);
  }

  /** Names a type from outside the SDK's package: `[]Pet` is `[]acme.Pet`, `shared.Pet` stays. */
  private qualifyType(goType: string, { packageName }: IGoSdkContext): string {
    const base = goType.slice(goType.lastIndexOf(']') + 1);
    const isLocal = !base.includes('.') && !goTestScalarTypes.has(base) && !unknownTypes.has(base);
    const prefix = goType.slice(0, goType.length - base.length);
    return isLocal ? `${prefix}${packageName}.${base}` : goType;
  }

  /** Names a struct field as the surface does. */
  private toFieldName(name: string, context: IGoSdkContext): string {
    const { responseTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.toFieldName(name, context)
      : responseTypeService.toFieldName(name, context);
  }

  /** An omission of a field's value. */
  private toOmission({ wireName }: IGoSampleField, reason: string): IGoTestOmission {
    return { wireName, reason };
  }
}
