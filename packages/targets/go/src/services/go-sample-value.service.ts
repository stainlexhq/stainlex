import { type IPropertyModel, PrimitiveKind, TypeReferenceKind } from '@stainlex/sdk-model';
import {
  type ITestObjectValue,
  type ITestValueEntry,
  type TestValue,
  TestValueKind,
} from '@stainlex/writer-kit';

import {
  exampleFile,
  goListPrefix,
  goMapPrefix,
  type GoSampleText,
  goUnknownTypes,
  isZeroStructLiteral,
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
import { listStructFields, toFormOwner } from '../constants/go-sample-owner.constant.js';
import { sharedPackageName } from '../constants/go-target.constant.js';
import { renderFieldRows } from '../constants/go-test-call-lines.constant.js';
import {
  goOptionalHelpers,
  goTestScalarTypes,
  writeGoTestLiteral,
} from '../constants/go-test-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoSampleOwner } from '../interfaces/i-go-sample-owner.js';
import type { IGoSamplePosition } from '../interfaces/i-go-sample-position.js';
import type { IGoSampleValueParts } from '../interfaces/i-go-sample-value-parts.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import { GoNamedValueService } from './go-named-value.service.js';
import { GoSentObjectService, unsentObjectReason } from './go-sent-object.service.js';

/** The type inside a v1 field's `param.Field[…]` or a v2 field's `param.Opt[…]`. */
const wrappedTypePattern = /^param\.(?:Field|Opt)\[(.*)\]$/;

/** Reads an ambiguous value as the value it holds. */
const toPlainValue = (value: TestValue): TestValue =>
  value.kind === TestValueKind.ambiguous ? value.value : value;

/** What the Go type of a field starts with when its model holds itself (`toModelFieldGoType`). */
const pointerPrefix = '*';

/** Whether a Go type is a list or a map. */
const isContainerType = (goType: string): boolean =>
  goType.startsWith(goListPrefix) || goType.startsWith(goMapPrefix);

/** The package of a `$shared` model, where an expression names it. */
const sharedPackagePattern = new RegExp(`\\b${sharedPackageName}[.]`);

/** A Go string literal, whose text names no package. */
const stringLiteralPattern = /"(?:[^"\\]|\\.)*"/g;

/**
 * Writes the value of a params field of any shape, in a Go sample (R-M, F36) and in a generated test (F35)
 * alike: a list literal, an enum's constant, a date, a params struct with its fields, nested ones too, on
 * both surfaces.
 *
 * @remarks
 * - The field's Go type is the one the SDK declares (`V1TypeService` and `ParamTypeService`), and the value is
 *   written as that type, so a call never holds a value its field does not take.
 * - A v1 value is wrapped in `F`, at every level (`param.Field[T]`); a v2 one is bare,
 *   an optional scalar or date in its `param.Opt` helper (`writeGoTestLiteral`). An element of a list or a map leaves
 *   out its type, as `gofmt -s` writes it.
 * - A v2 string constant is left out: its zero value sends it.
 * - A v1 declared union of primitives takes its value as the `shared.Union*` type that carries it.
 * - A file is always the same one, whatever value the field is given (`exampleFile`).
 * - What has no literal here is an omission with its reason: a required one leaves out the object that holds
 *   it, an optional one is left out of that object, and reported.
 * - How a pinned SDK's tests write a date, a map and a union in full is UNCONFIRMED: no page of the reference
 *   quotes one. They are filled in full, which is cited (H:instance_test.go:31-128@8dd4897).
 */
export class GoSampleValueService {
  /** Writes the values of declared enums and unions. */
  private readonly goNamedValueService: GoNamedValueService;

  /** Fills a required object that would not be sent. */
  private readonly goSentObjectService: GoSentObjectService;

  /**
   * @param parts - the services that type, find and name fields and models.
   */
  constructor(private readonly parts: IGoSampleValueParts) {
    this.goNamedValueService = new GoNamedValueService(parts.goTypeService);
    this.goSentObjectService = new GoSentObjectService(
      this.goNamedValueService,
      parts.testValueDeriverService,
    );
  }

  /**
   * Writes a field's value.
   *
   * @param field - a params field, or a property of a model one holds.
   * @param value - its value.
   * @param owner - the struct that holds it.
   * @param context - the SDK.
   * @returns the expression, the packages it imports and what it leaves out, or why it is not written.
   */
  renderField(
    field: IGoParamsField,
    value: TestValue,
    owner: IGoSampleOwner,
    context: IGoSdkContext,
  ): IGoTestArgument | IGoTestOmission {
    if (this.isFile(field)) {
      return exampleFile;
    }
    const leftOut: IGoTestOmission[] = [];
    const expression = this.writeField({ field, owner, context, leftOut }, value);
    return typeof expression === 'string'
      ? { expression, imports: this.listImports(expression, context), leftOut }
      : expression;
  }

  /** Whether a field is a file. */
  private isFile({ type }: IGoParamsField): boolean {
    return type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.file;
  }

  /** The packages an expression names, outside its string literals. */
  private listImports(expression: string, { modulePath }: IGoSdkContext): string[] {
    const code = expression.replaceAll(stringLiteralPattern, '');
    return [
      ...(code.includes('time.Date(') ? ['time'] : []),
      ...(sharedPackagePattern.test(code) ? [`${modulePath}/${sharedPackageName}`] : []),
    ];
  }

  /** Writes a field's value as the surface wraps it. */
  private writeField(position: IGoSamplePosition, given: TestValue): GoSampleText {
    const { field, context } = position;
    const value = toPlainValue(given);
    const fieldType = this.toFieldType(position);
    if (fieldType === null) {
      return omitSampleValue(field, 'a type the Go writer has no value of');
    }
    const goType = wrappedTypePattern.exec(fieldType)?.[1] ?? fieldType;
    const isV1 = context.namingContext.surface === GoSurface.v1;
    const isBare = isV1 ? field.isWholeBody === true : goType === fieldType;
    if (isBare) {
      return this.writeBare(goType, position, value);
    }
    return isV1 || goOptionalHelpers.has(goType)
      ? this.writeWrapped(goType, position, value)
      : omitSampleValue(field, `an optional ${goType}, which the Go writer has no value of`);
  }

  /**
   * Writes a value as it is, a required v2 object that would not be sent with the first optional field that
   * changes that (`GoSentObjectService`).
   */
  private writeBare(goType: string, position: IGoSamplePosition, value: TestValue): GoSampleText {
    const text = this.writeTyped(goType, position, value);
    if (typeof text !== 'string' || this.goSentObjectService.isSent(position, text)) {
      return text;
    }
    return (
      this.goSentObjectService
        .listFilledValues(position, value)
        .map((filled) => this.writeTyped(goType, position, filled))
        .find((filled) => typeof filled === 'string' && !isZeroStructLiteral(filled)) ??
      omitSampleValue(position.field, unsentObjectReason)
    );
  }

  /** Writes a value inside `F`, or a scalar or a date inside its `param.Opt` helper. */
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
    if (typeof text !== 'string') {
      return text;
    }
    if (context.namingContext.surface === GoSurface.v2) {
      return `${context.packageName}.${goOptionalHelpers.get(goType) ?? ''}(${text})`;
    }
    // Go reads a type parameter from the value, whose type is not the interface the field takes.
    const isInterface = goUnknownTypes.has(goType) || this.goNamedValueService.isUnion(position);
    const typeArgument = isInterface ? `[${qualifySampleType(goType, context)}]` : '';
    return `${context.packageName}.F${typeArgument}(${text})`;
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
    if (goOptionalHelpers.has(goType)) {
      return writeSampleScalar(field, value, goType);
    }
    if (goType.startsWith(pointerPrefix)) {
      const pointed = this.writeTyped(goType.slice(pointerPrefix.length), position, value);
      return typeof pointed === 'string' ? `&${pointed}` : pointed;
    }
    if (isContainerType(goType)) {
      return this.writeContainer(goType, position, value);
    }
    return value.kind === TestValueKind.object
      ? this.writeObject(goType, position, value)
      : this.goNamedValueService.writeValue(goType, position, value);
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

  /** Writes an object: a declared model's params form, or an inline object's own struct. */
  private writeObject(
    goType: string,
    position: IGoSamplePosition,
    { entries }: ITestObjectValue,
  ): GoSampleText {
    const { field, owner, context, leftOut } = position;
    const model = this.goNamedValueService.findModel(position);
    if (model?.nonObjectType === null) {
      return this.writeStruct(goType, model.properties, entries, {
        owner: toFormOwner(model),
        context,
        leftOut,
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
      leftOut,
    });
  }

  /** Writes a params struct's literal, a field a line: the fields the value has, in the struct's order. */
  private writeStruct(
    goType: string,
    properties: readonly IPropertyModel[],
    entries: readonly ITestValueEntry[],
    { owner, context, leftOut }: Omit<IGoSamplePosition, 'field'>,
  ): GoSampleText {
    const rows: string[][] = [];
    const isSet = ({ wireName }: IGoParamsField): boolean =>
      entries.some((entry) => entry.wireName === wireName);
    const fields = listStructFields(properties, context).filter(
      (field) => field.isRequired || isSet(field),
    );
    for (const field of fields) {
      const entry = entries.find(({ wireName }) => wireName === field.wireName);
      const text =
        entry === undefined
          ? omitSampleValue(field, 'a required field with no value')
          : this.writeField({ field, owner, context, leftOut }, entry.value);
      if (typeof text === 'string') {
        rows.push([`${this.toFieldName(field.name, context)}:`, `${text},`]);
      } else if (field.isRequired) {
        return text;
      } else {
        leftOut.push(text);
      }
    }
    const lines = renderFieldRows(rows, '\t', this.parts.goSourceService);
    const typeName = qualifySampleType(goType, context);
    return rows.length === 0 ? `${typeName}{}` : [`${typeName}{`, ...lines, '}'].join('\n');
  }

  /** Names a struct field as the surface does. */
  private toFieldName(name: string, context: IGoSdkContext): string {
    const { responseTypeService, v1TypeService } = this.parts;
    return context.namingContext.surface === GoSurface.v1
      ? v1TypeService.toFieldName(name, context)
      : responseTypeService.toFieldName(name, context);
  }
}
