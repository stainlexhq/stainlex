import {
  type IParameterModel,
  type ISdkModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { TestValueKind } from '@stainlex/writer-kit';

import {
  goTestScalarTypes,
  isOfGoTestType,
  toGoPathLiteral,
  writeGoTestLiteral,
} from '../constants/go-test-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import type { IGoTestValueSource } from '../interfaces/i-go-test-value-source.js';
import type { GoTypeService } from './go-type.service.js';

/** How a reason names a shape the test writer does not write; any other is `an object`. */
const shapeNames: ReadonlyMap<TypeReferenceKind, string> = new Map([
  [TypeReferenceKind.enum, 'an enum'],
  [TypeReferenceKind.constant, 'a constant'],
  [TypeReferenceKind.array, 'a list'],
  [TypeReferenceKind.union, 'a union'],
]);

/** The file every v2 test uploads, and every raw body it sends (A:betafile_test.go:156@80df704, H:volume_test.go:115@8dd4897). */
export const exampleFile: IGoTestArgument = {
  expression: 'io.Reader(bytes.NewBuffer([]byte("Example data")))',
  imports: ['bytes', 'io'],
};

/**
 * Says a value is of a shape the Go test writer does not write, worded to follow `is`.
 *
 * @param shape - the shape, for example `an enum`.
 * @returns the reason.
 */
export const toNotWrittenReason = (shape: string): string =>
  `${shape}, which the Go test writer does not write yet`;

/**
 * Writes one value of a generated Go call as the surface takes it, or says why it is not written
 * (moved out of `GoTestCallService` in M8 task 735, unchanged; its remarks give the rules).
 */
export class GoTestValueService {
  /**
   * @param goTypeService - writes a value's Go type.
   */
  constructor(private readonly goTypeService: GoTypeService) {}

  /**
   * Writes one value: a scalar of the surface's form, or why it cannot be written.
   *
   * @param parameter - a path argument or a params field.
   * @param context - the SDK.
   * @param source - where the value comes from.
   * @param isPositional - whether it is a positional path argument rather than a struct field.
   * @returns the value, or what is left out and why.
   */
  renderScalar(
    parameter: IParameterModel,
    context: IGoSdkContext,
    source: IGoTestValueSource,
    isPositional: boolean,
  ): IGoTestArgument | IGoTestOmission {
    if (!isPositional && this.isWrittenFile(parameter.type, context.namingContext.surface)) {
      return exampleFile;
    }
    const goType = this.resolveGoType(parameter, context, isPositional);
    if (typeof goType !== 'string') {
      return goType;
    }
    const scalar = isPositional
      ? this.resolvePathLiteral(parameter, source, goType)
      : this.resolveScalar(parameter, source, goType);
    if (typeof scalar === 'object') {
      return scalar;
    }
    const isBare = parameter.isRequired && !parameter.type.isNullable;
    const expression = isPositional
      ? String(scalar)
      : writeGoTestLiteral(scalar, goType, context, isBare);
    return { expression, imports: [] };
  }

  /**
   * The source's value for a parameter, when it is a scalar of the Go type; else why it is not
   * written: the deriver's reason for a value with no valid derivation, or a value of another type.
   */
  private resolveScalar(
    parameter: IParameterModel,
    source: IGoTestValueSource,
    goType: string,
  ): string | number | boolean | IGoTestOmission {
    const value = source.resolveValue(parameter);
    if (value === null) {
      return this.toOmission(parameter, `a value the test has none of type ${goType} for`);
    }
    if (value.kind === TestValueKind.omitted) {
      return this.toOmission(parameter, value.reason);
    }
    const scalar = value.kind === TestValueKind.scalar ? value.value : null;
    if (!isOfGoTestType(scalar, goType)) {
      return this.toOmission(parameter, `a value the test has none of type ${goType} for`);
    }
    return scalar;
  }

  /**
   * The literal of a path argument (`toGoPathLiteral`): a `string` argument's text quoted, a number or
   * a boolean as the text the request's path carries (`K:client_test.go:41@4b86a0d` passes the
   * `default` example's `"dnedry"`; a README example may give a path param as a number, which no pin
   * shows, UNCONFIRMED); an `int64` or `float64` argument's number bare. Anything else has none.
   */
  private resolvePathLiteral(
    parameter: IParameterModel,
    source: IGoTestValueSource,
    goType: string,
  ): string | IGoTestOmission {
    const value = source.resolveValue(parameter);
    if (value?.kind === TestValueKind.omitted) {
      return this.toOmission(parameter, value.reason);
    }
    const scalar = value?.kind === TestValueKind.scalar ? value.value : null;
    const literal = scalar === null ? null : toGoPathLiteral(scalar, goType);
    return literal ?? this.toOmission(parameter, 'a value the test has no path text for');
  }

  /** Whether a v2 field is a file, which the test fills with its example reader. */
  private isWrittenFile(type: TypeReference, surface: GoSurface): boolean {
    return (
      surface === GoSurface.v2 &&
      type.kind === TypeReferenceKind.primitive &&
      type.primitive === PrimitiveKind.file
    );
  }

  /**
   * The Go scalar type a value is written as: a positional argument's
   * (`GoTypeService.toPathArgumentType`), whose bare literal is an untyped constant, else the
   * field's untagged primitive; or why the field's shape is not written.
   */
  private resolveGoType(
    parameter: IParameterModel,
    context: IGoSdkContext,
    isPositional: boolean,
  ): string | IGoTestOmission {
    const { type } = parameter;
    if (type.kind !== TypeReferenceKind.primitive) {
      return this.toOmission(
        parameter,
        toNotWrittenReason(this.describeShape(type, context.model)),
      );
    }
    const { surface } = context.namingContext;
    const goType = isPositional
      ? this.goTypeService.toPathArgumentType(type, surface)
      : this.goTypeService.toFormattedType(type, surface);
    if (goType === null || !goTestScalarTypes.has(goType)) {
      return this.toOmission(parameter, toNotWrittenReason(`a ${goType ?? type.primitive}`));
    }
    return goType;
  }

  /** An omission of a parameter's value. */
  private toOmission(parameter: IParameterModel, reason: string): IGoTestOmission {
    return { wireName: parameter.wireName, reason };
  }

  /** Names the shape of a non-primitive type, for the reason its value is not written. */
  private describeShape(type: TypeReference, model: ISdkModel): string {
    const isEnumModel =
      type.kind === TypeReferenceKind.model &&
      model.models.find(({ name }) => name === type.name)?.nonObjectType?.kind ===
        TypeReferenceKind.enum;
    return isEnumModel ? 'an enum' : (shapeNames.get(type.kind) ?? 'an object');
  }
}
