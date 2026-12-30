import { type TestValue, TestValueKind } from '@stainlex/writer-kit';

import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoTestArgument } from '../interfaces/i-go-test-argument.js';
import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';
import { goTestScalarTypes, isOfGoTestType } from './go-test-literal.constant.js';
import { goTimeType, toGoTimeLiteral } from './go-time-literal.constant.js';

/** A Go expression, or why a value has none. */
export type GoSampleText = string | IGoTestOmission;

/**
 * The file a call uploads, and the raw body it sends (A:betafile_test.go:156@80df704,
 * H:volume_test.go:115@8dd4897).
 */
export const exampleFile: IGoTestArgument = {
  expression: 'io.Reader(bytes.NewBuffer([]byte("Example data")))',
  imports: ['bytes', 'io'],
  leftOut: [],
};

/** The Go types an unknown JSON value is held as: v2's `any` and v1's `interface{}`. */
export const goUnknownTypes: ReadonlySet<string> = new Set(['any', 'interface{}']);

/** What precedes a list's items in a Go type. */
export const goListPrefix = '[]';

/** What precedes a map's values in a Go type. */
export const goMapPrefix = 'map[string]';

/**
 * Writes a scalar as an untyped Go constant.
 *
 * @param value - the scalar.
 * @returns the literal, a string quoted.
 */
export const toPlainLiteral = (value: string | number | boolean): string =>
  typeof value === 'string' ? toGoStringLiteral(value) : String(value);

/**
 * Leaves a field's value out of a sample or a test.
 *
 * @param field - the field.
 * @param reason - what the value is, worded to follow `is`.
 * @returns the omission.
 */
export const omitSampleValue = ({ wireName }: IGoParamsField, reason: string): IGoTestOmission => ({
  wireName,
  reason,
});

/**
 * Leaves out a value whose Go type has no literal here.
 *
 * @param field - the field.
 * @param goType - its Go type.
 * @returns the omission.
 */
export const omitUnwrittenType = (field: IGoParamsField, goType: string): IGoTestOmission =>
  omitSampleValue(field, `a ${goType}, which the Go writer has no value of`);

/**
 * Leaves out a value that is not of its field's Go type.
 *
 * @param field - the field.
 * @param goType - its Go type.
 * @returns the omission.
 */
export const omitMismatch = (field: IGoParamsField, goType: string): IGoTestOmission =>
  omitSampleValue(field, `a value there is none of type ${goType} for`);

/**
 * Reads a value as a scalar of a Go type.
 *
 * @param field - the field.
 * @param value - its value, not an ambiguous one.
 * @param goType - a type of `goTestScalarTypes`.
 * @returns the scalar, or why it is none.
 */
export const readSampleScalar = (
  field: IGoParamsField,
  value: TestValue,
  goType: string,
): string | number | boolean | IGoTestOmission => {
  if (value.kind === TestValueKind.omitted) {
    return omitSampleValue(field, value.reason);
  }
  const scalar = value.kind === TestValueKind.scalar ? value.value : null;
  return isOfGoTestType(scalar, goType) ? scalar : omitMismatch(field, goType);
};

/**
 * Writes a value as a bare scalar of a Go type, a date as a `time.Time` (`toGoTimeLiteral`).
 *
 * @param field - the field.
 * @param value - its value.
 * @param goType - a type of `goOptionalHelpers`.
 * @returns the literal, or why there is none.
 */
export const writeSampleScalar = (
  field: IGoParamsField,
  value: TestValue,
  goType: string,
): GoSampleText => {
  const isTime = goType === goTimeType;
  const scalar = readSampleScalar(field, value, isTime ? 'string' : goType);
  if (typeof scalar === 'object') {
    return scalar;
  }
  return isTime
    ? (toGoTimeLiteral(String(scalar)) ?? omitMismatch(field, goType))
    : toPlainLiteral(scalar);
};

/** A line of a struct literal whose every field holds its type's zero value. */
const zeroStructLinePattern = /^\t*(?:[\w.]+\{\}?|\w+: +(?:-?0|""|false|[\w.]+\{\}?),|\},?)$/;

/**
 * Whether a struct's literal is its type's zero value, which an `omitzero` field does not send
 * (`runtime/v2/internal/encoding/json/encode.go`).
 *
 * @param text - the literal.
 * @returns whether no field of it, nor of a struct in it, is set to anything else.
 */
export const isZeroStructLiteral = (text: string): boolean =>
  text.split('\n').every((line) => zeroStructLinePattern.test(line));

/**
 * Writes a map entry: its quoted key, then its value.
 *
 * @param key - the key.
 * @param text - the value's text.
 * @returns the entry, or the value's omission.
 */
export const toMapEntry = (key: string, text: GoSampleText): GoSampleText =>
  typeof text === 'string' ? `${toGoStringLiteral(key)}: ${text}` : text;

/**
 * Joins a list's or a map's elements into its literal.
 *
 * @param typeName - the literal's type.
 * @param parts - the elements.
 * @returns the literal, or the first omission among the elements.
 */
export const joinSampleLiteral = (
  typeName: string,
  parts: readonly GoSampleText[],
): GoSampleText => {
  const texts: string[] = [];
  for (const part of parts) {
    if (typeof part !== 'string') {
      return part;
    }
    texts.push(part);
  }
  return `${typeName}{${texts.join(', ')}}`;
};

/**
 * Names a type from outside the SDK's package: `[]Pet` is `[]acme.Pet`, and `shared.Pet` stays.
 *
 * @param goType - the type as the SDK's package names it.
 * @param context - the SDK, whose package it is.
 * @returns the type as a sample names it.
 */
export const qualifySampleType = (
  goType: string,
  { packageName }: Pick<IGoSdkContext, 'packageName'>,
): string => {
  const base = goType.slice(goType.lastIndexOf(']') + 1);
  const isBuiltIn = goTestScalarTypes.has(base) || goUnknownTypes.has(base);
  const prefix = goType.slice(0, goType.length - base.length);
  return isBuiltIn || base.includes('.') ? goType : `${prefix}${packageName}.${base}`;
};

/**
 * Writes a JSON value of a field that takes any.
 *
 * @param field - the field.
 * @param value - its value.
 * @param goType - a type of `goUnknownTypes`.
 * @returns the expression, or why there is none.
 */
export const writeUnknownValue = (
  field: IGoParamsField,
  value: TestValue,
  goType: string,
): GoSampleText => {
  const write = (item: TestValue): GoSampleText => writeUnknownValue(field, item, goType);
  switch (value.kind) {
    case TestValueKind.scalar:
      return value.value === null ? 'nil' : toPlainLiteral(value.value);
    case TestValueKind.list:
      return joinSampleLiteral(`${goListPrefix}${goType}`, value.items.map(write));
    case TestValueKind.object:
      return joinSampleLiteral(
        `${goMapPrefix}${goType}`,
        value.entries.map((entry) => toMapEntry(entry.wireName, write(entry.value))),
      );
    case TestValueKind.ambiguous:
      return write(value.value);
    case TestValueKind.omitted:
      return omitSampleValue(field, value.reason);
    case TestValueKind.file:
      return omitSampleValue(field, 'a file inside a JSON value');
  }
};
