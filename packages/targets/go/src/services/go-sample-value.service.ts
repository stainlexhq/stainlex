import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IPropertyModel,
  orderSchemaFields,
  ParameterLocation,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type ITestObjectValue,
  type ITestValueEntry,
  type TestValue,
  TestValueKind,
} from '@stainlex/writer-kit';

import {
  goListPrefix,
  goMapPrefix,
  type GoSampleText,
  goUnknownTypes,
  joinSampleLiteral,
  omitMismatch,
  omitSampleValue,
  omitUnwrittenType,
  qualifySampleType,
  readSampleScalar,
  toMapEntry,
  writeSampleScalar,
  writeUnknownValue,
} from '../constants/go-sample-literal.constant.js';
import { toFormOwner } from '../constants/go-sample-owner.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { sharedPackageName } from '../constants/go-target.constant.js';
import { renderFieldRows } from '../constants/go-test-call-lines.constant.js';
import { goTestScalarTypes, writeGoTestLiteral } from '../constants/go-test-literal.constant.js';
import { listRequestProperties } from '../constants/go-written-scope.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSamplePosition } from '../interfaces/i-go-sample-position.js';
import type { IGoSampleValueParts } from '../interfaces/i-go-sample-value-parts.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';

/** The type inside a v1 field's `param.Field[…]` or a v2 field's `param.Opt[…]`. */
const wrappedTypePattern = /^param\.(?:Field|Opt)\[(.*)\]$/;

/** Reads an ambiguous value as the value it holds. */
const toPlainValue = (value: TestValue): TestValue =>
  value.kind === TestValueKind.ambiguous ? value.value : value;

/** The package of a `$shared` model's Go name. */
const sharedNamePattern = new RegExp(`^${sharedPackageName}[.]`);

/** What the Go type of a field starts with when its model holds itself (`toModelFieldGoType`). */
const pointerPrefix = '*';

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
    field: IGoParamsField,
    value: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): IGoTestArgument | IGoTestOmission {
    const expression = this.writeField({ field, owner, context }, value);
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
  private writeField(position: IGoSamplePosition, given: TestValue): GoSampleText {
    const { field, context } = position;
    const value = toPlainValue(given);
    const fieldType = this.toFieldType(position);
    if (fieldType === null) {
      return omitSampleValue(field, 'a type the Go sample writer does not write');
    }
    const goType = wrappedTypePattern.exec(fieldType)?.[1] ?? fieldType;
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const isBare = isV1 ? field.isWholeBody === true : goType === fieldType;
    if (isBare) {
      return this.writeTyped(goType, position, value);
    }
    return isV1 || goTestScalarTypes.has(goType)
      ? this.writeWrapped(goType, position, value)
      : omitSampleValue(field, `an optional ${goType}, which the Go sample writer does not write`);
  }

  /** Writes a value inside `F`, or inside its `param.Opt` helper: both surfaces' form of a scalar. */
  private writeWrapped(
    goType: string,
    position: IGoSamplePosition,
    value: TestValue,
  ): GoSampleText {
    const { field, context } = position;
    if (goTestScalarTypes.has(goType)) {
      const scalar = readSampleScalar(field, value, goType);
      return typeof scalar === 'object'
        ? scalar
        : writeGoTestLiteral(scalar, goType, context, false);
    }
    const text = this.writeTyped(goType, position, value);
    const typeArgument = goUnknownTypes.has(goType) ? `[${goType}]` : '';
    return typeof text === 'string' ? `${context.packageName}.F${typeArgument}(${text})` : text;
  }

  /** The Go type the SDK declares a field with, or `null` for one it does not write. */
  private toFieldType({ field, owner, context }: IGoSamplePosition): string | null {
    const { paramTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.toParamsFieldType(field.type, owner.enumOwnerName, field.name, context)
      : paramTypeService.toParamsFieldType(field, owner.scope, context);
  }

  /** Writes a value as a Go type that is not wrapped, with the type's name where Go needs it. */
  private writeTyped(goType: string, position: IGoSamplePosition, given: TestValue): GoSampleText {
    const { field } = position;
    const value = toPlainValue(given);
    if (value.kind === TestValueKind.omitted) {
      return omitSampleValue(field, value.reason);
    }
    if (goUnknownTypes.has(goType)) {
      return writeUnknownValue(field, value, goType);
    }
    if (goTestScalarTypes.has(goType)) {
      return writeSampleScalar(field, value, goType);
    }
    if (goType.startsWith(pointerPrefix)) {
      const pointed = this.writeTyped(goType.slice(pointerPrefix.length), position, value);
      return typeof pointed === 'string' ? `&${pointed}` : pointed;
    }
    const isContainer = goType.startsWith(goListPrefix) || goType.startsWith(goMapPrefix);
    return isContainer
      ? this.writeContainer(goType, position, value)
      : this.writeNamed(goType, position, value);
  }

  /** Writes a list or a map, its elements without their type's name. */
  private writeContainer(
    goType: string,
    position: IGoSamplePosition,
    value: TestValue,
  ): GoSampleText {
    const { field, context } = position;
    const { type } = field;
    const isList = goType.startsWith(goListPrefix);
    const elementType = goType.slice((isList ? goListPrefix : goMapPrefix).length);
    const element =
      type.kind === TypeReferenceKind.array
        ? type.items
        : this.parts.goTypeService.findMapValues(type);
    if (element === null) {
      return omitUnwrittenType(field, goType);
    }
    const elidedName = qualifySampleType(elementType, context);
    const write = (item: TestValue): GoSampleText => {
      const itemPosition = { ...position, field: { ...field, type: element } };
      const text = this.writeTyped(elementType, itemPosition, item);
      return typeof text === 'string' && text.startsWith(`${elidedName}{`)
        ? text.slice(elidedName.length)
        : text;
    };
    const typeName = qualifySampleType(goType, context);
    if (isList && value.kind === TestValueKind.list) {
      return joinSampleLiteral(typeName, value.items.map(write));
    }
    return !isList && value.kind === TestValueKind.object
      ? joinSampleLiteral(
          typeName,
          value.entries.map((entry) => toMapEntry(entry.wireName, write(entry.value))),
        )
      : omitMismatch(field, goType);
  }

  /** Writes a value of a type the SDK names: an enum's constant, or a struct with its fields. */
  private writeNamed(goType: string, position: IGoSamplePosition, value: TestValue): GoSampleText {
    const { field, context } = position;
    if (value.kind === TestValueKind.object) {
      return this.writeObject(goType, position, value);
    }
    if (value.kind !== TestValueKind.scalar || typeof value.value !== 'string') {
      return omitMismatch(field, goType);
    }
    const valueType = this.findModel(position)?.nonObjectType ?? field.type;
    if (valueType.kind === TypeReferenceKind.enum) {
      return this.writeEnum(goType, valueType, value.value, context);
    }
    return this.isOpenEnum(position)
      ? toGoStringLiteral(value.value)
      : omitUnwrittenType(field, goType);
  }

  /** Whether a field's type is a v2 open enum, an alias of `string`, which takes the text as it is. */
  private isOpenEnum(position: IGoSamplePosition): boolean {
    const model = this.findModel(position);
    return (
      model !== undefined && this.parts.goTypeService.toOpenEnum(model, position.context) !== null
    );
  }

  /** The declared model a field's type names, if any. */
  private findModel({ field, context }: IGoSamplePosition): IModelDefinition | undefined {
    return field.type.kind === TypeReferenceKind.model
      ? this.parts.goTypeService.findModel(field.type.name, context)
      : undefined;
  }

  /** Writes an object: a declared model's params form, or an inline object's own struct. */
  private writeObject(
    goType: string,
    position: IGoSamplePosition,
    { entries }: ITestObjectValue,
  ): GoSampleText {
    const { field, owner, context } = position;
    const model = this.findModel(position);
    if (model?.nonObjectType === null) {
      return this.writeStruct(goType, model.properties, entries, {
        owner: toFormOwner(model),
        context,
      });
    }
    if (field.type.kind !== TypeReferenceKind.object) {
      return omitUnwrittenType(field, goType);
    }
    const { inlineObjectSuffix } = owner.scope;
    const ownerName = goType.slice(0, goType.length - inlineObjectSuffix.length);
    const scope = { ...owner.scope, inlineEnumOwner: ownerName, isInlineObject: true };
    return this.writeStruct(goType, field.type.properties, entries, {
      owner: { enumOwnerName: ownerName, scope },
      context,
    });
  }

  /** Writes a params struct's literal, a field a line: the fields the value has, in the struct's order. */
  private writeStruct(
    goType: string,
    properties: readonly IPropertyModel[],
    entries: readonly ITestValueEntry[],
    { owner, context }: Omit<IGoSamplePosition, 'field'>,
  ): GoSampleText {
    const rows: string[][] = [];
    for (const field of this.listStructFields(properties, context)) {
      const entry = entries.find(({ wireName }) => wireName === field.wireName);
      const text =
        entry === undefined
          ? omitSampleValue(field, 'a required field with no value')
          : this.writeField({ field, owner, context }, entry.value);
      if (typeof text === 'string') {
        rows.push([`${this.toFieldName(field.name, context)}:`, `${text},`]);
      } else if (field.isRequired) {
        return text;
      }
    }
    const lines = renderFieldRows(rows, '\t', this.parts.goSourceService);
    const typeName = qualifySampleType(goType, context);
    return rows.length === 0 ? `${typeName}{}` : [`${typeName}{`, ...lines, '}'].join('\n');
  }

  /** The fields of a params struct a sample can set, in its order: v2 sends a constant itself. */
  private listStructFields(
    properties: readonly IPropertyModel[],
    { model, namingContext }: IGoSdkContext,
  ): IGoParamsField[] {
    const isV2 = namingContext.surface === GoSurface.v2;
    const fields = listRequestProperties(properties)
      .filter(({ type }) => !(isV2 && type.kind === TypeReferenceKind.constant))
      .map((property) => ({
        ...property,
        name: property.wireName,
        location: ParameterLocation.body,
      }));
    return orderSchemaFields(fields, model.sortsSchemaProperties);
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
    const typeName = qualifySampleType(goType, context);
    return constant === undefined
      ? `${typeName}(${toGoStringLiteral(value)})`
      : `${typeName.slice(0, typeName.length - localName.length)}${constant}`;
  }

  /** Names a struct field as the surface does. */
  private toFieldName(name: string, context: IGoSdkContext): string {
    const { responseTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.toFieldName(name, context)
      : responseTypeService.toFieldName(name, context);
  }
}
