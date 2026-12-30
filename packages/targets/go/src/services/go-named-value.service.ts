import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IUnionTypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type TestValue, TestValueKind } from '@stainlex/writer-kit';

import {
  type GoSampleText,
  omitMismatch,
  omitUnwrittenType,
  qualifySampleType,
  toPlainLiteral,
} from '../constants/go-sample-literal.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { sharedPackageName } from '../constants/go-target.constant.js';
import { isOfGoTestType } from '../constants/go-test-literal.constant.js';
import { goV1SharedUnionTypes } from '../constants/go-v1-shared-union-types.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSamplePosition } from '../interfaces/i-go-sample-position.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { GoTypeService } from './go-type.service.js';

/** The package of a `$shared` model's Go name. */
const sharedNamePattern = new RegExp(`^${sharedPackageName}[.]`);

/**
 * Writes a scalar as a type the SDK names (moved out of `GoSampleValueService`, to keep it under the line
 * cap): an enum's constant, a v2 open enum's text, or a primitive of a v1 union.
 */
export class GoNamedValueService {
  /**
   * @param goTypeService - finds models and names enum constants.
   */
  constructor(private readonly goTypeService: GoTypeService) {}

  /**
   * Finds the declared model a field's type names.
   *
   * @param position - the field and the SDK.
   * @returns the model, or `undefined` when the type names none.
   */
  findModel({ field, context }: IGoSamplePosition): IModelDefinition | undefined {
    return field.type.kind === TypeReferenceKind.model
      ? this.goTypeService.findModel(field.type.name, context)
      : undefined;
  }

  /**
   * Whether a field takes a v1 declared union, an interface that Go cannot read from the value.
   *
   * @param position - the field and the SDK.
   * @returns whether it does.
   */
  isUnion(position: IGoSamplePosition): boolean {
    return this.findUnion(position) !== null;
  }

  /**
   * Writes a scalar as its field's named type.
   *
   * @param goType - the type.
   * @param position - the field and the SDK.
   * @param value - its value, not an object.
   * @returns the expression, or why there is none.
   */
  writeValue(goType: string, position: IGoSamplePosition, value: TestValue): GoSampleText {
    const { field } = position;
    const scalar = value.kind === TestValueKind.scalar ? value.value : null;
    const union = this.findUnion(position);
    if (union !== null) {
      return this.writeUnion(union, scalar) ?? omitMismatch(field, goType);
    }
    return typeof scalar === 'string'
      ? this.writeText(goType, position, scalar)
      : omitMismatch(field, goType);
  }

  /** Writes a text as an enum's constant, or as it is for an open enum. */
  private writeText(goType: string, position: IGoSamplePosition, text: string): GoSampleText {
    const { field, context } = position;
    const valueType = this.findModel(position)?.nonObjectType ?? field.type;
    if (valueType.kind === TypeReferenceKind.enum) {
      return this.writeEnum(goType, valueType, text, context);
    }
    return this.isOpenEnum(position) ? toGoStringLiteral(text) : omitUnwrittenType(field, goType);
  }

  /** The declared v1 union a field's type names, if any; v2 writes one only as an open enum. */
  private findUnion(position: IGoSamplePosition): IUnionTypeReference | null {
    const type = this.findModel(position)?.nonObjectType;
    const isV1 = position.context.namingContext.surface === GoSurface.v1;
    return isV1 && type?.kind === TypeReferenceKind.union ? type : null;
  }

  /** Writes a primitive as the `shared` type that carries it in a v1 union (`goV1SharedUnionTypes`). */
  private writeUnion(
    { variants }: IUnionTypeReference,
    scalar: string | number | boolean | null,
  ): string | null {
    const names = variants.flatMap(({ type }) => {
      const sharedType =
        type.kind === TypeReferenceKind.primitive
          ? goV1SharedUnionTypes.get(type.primitive)
          : undefined;
      return sharedType !== undefined && isOfGoTestType(scalar, sharedType.underlyingType)
        ? [sharedType.name]
        : [];
    });
    const [name] = names;
    return name === undefined || scalar === null
      ? null
      : `${sharedPackageName}.${name}(${toPlainLiteral(scalar)})`;
  }

  /** Whether a field's type is a v2 open enum, an alias of `string`, which takes the text as it is. */
  private isOpenEnum(position: IGoSamplePosition): boolean {
    const model = this.findModel(position);
    return model !== undefined && this.goTypeService.toOpenEnum(model, position.context) !== null;
  }

  /** Writes an enum's constant, or a conversion for a value it does not list. */
  private writeEnum(
    goType: string,
    type: IEnumTypeReference,
    value: string,
    context: IGoSdkContext,
  ): string {
    const localName = goType.replace(sharedNamePattern, '');
    const constants = this.goTypeService.toEnumConstantNames(type, localName, context);
    const constant = constants?.[type.members.findIndex((member) => member.value === value)];
    const typeName = qualifySampleType(goType, context);
    return constant === undefined
      ? `${typeName}(${toGoStringLiteral(value)})`
      : `${typeName.slice(0, typeName.length - localName.length)}${constant}`;
  }
}
