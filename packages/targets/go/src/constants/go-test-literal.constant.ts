import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';
import { goTimeType } from './go-time-literal.constant.js';

/** The Go types of a scalar value: the untagged primitives both surfaces share. */
export const goTestScalarTypes: ReadonlySet<string> = new Set([
  'string',
  'int64',
  'float64',
  'bool',
]);

/** The v2 helper that wraps an optional value of each type in `param.Opt` (H:field.go@8dd4897). */
export const goOptionalHelpers: ReadonlyMap<string, string> = new Map([
  ['string', 'String'],
  ['int64', 'Int'],
  ['float64', 'Float'],
  ['bool', 'Bool'],
  [goTimeType, 'Time'],
]);

/**
 * Whether a JSON scalar fits a Go scalar type of `goTestScalarTypes`.
 *
 * @param value - the scalar, or `null` for none.
 * @param goType - the Go type.
 * @returns whether the value can be written as the type.
 */
export const isOfGoTestType = (
  value: string | number | boolean | null,
  goType: string,
): value is string | number | boolean => {
  switch (goType) {
    case 'string':
      return typeof value === 'string';
    case 'int64':
      return typeof value === 'number' && Number.isInteger(value);
    case 'float64':
      return typeof value === 'number';
    default:
      return typeof value === 'boolean';
  }
};

/**
 * Writes a positional path argument's literal (M18 task 1330): a `string` argument's text quoted,
 * whatever scalar gives it; an `int64` or `float64` argument's number bare, an untyped constant
 * (WG `pet.go:50@21c4647e`, `petID int64`).
 *
 * @param value - the scalar the test value gives.
 * @param goType - the argument's Go type, `GoTypeService.toPathArgumentType`'s.
 * @returns the literal, or `null` when the value is not of a numeric argument's type.
 */
export const toGoPathLiteral = (
  value: string | number | boolean,
  goType: string,
): string | null => {
  if (goType === 'string') {
    return toGoStringLiteral(String(value));
  }
  return isOfGoTestType(value, goType) ? String(value) : null;
};

/**
 * Writes a params field's scalar as the surface takes it (M5b task 466): on v2 a required,
 * non-nullable one bare and any other through its `param.Opt` helper (H:instance_test.go:31-35@8dd4897,
 * `Float(0.7)` A:message_test.go:123@80df704); on v1 every one through `F`, an integer as `int64(n)` and a
 * number with six decimals (O:searchforroute_test.go:29-30@f279718, `F(0.000000)` in
 * O:arrivalsanddeparturesforlocation_test.go:29@f279718).
 *
 * @param value - the scalar, of the Go type.
 * @param goType - the field's Go type.
 * @param context - the SDK: its surface and root package.
 * @param isBare - whether v2 writes it bare: it is required and not nullable.
 * @returns the expression.
 */
export const writeGoTestLiteral = (
  value: string | number | boolean,
  goType: string,
  context: Pick<IGoSdkContext, 'packageName' | 'namingContext'>,
  isBare: boolean,
): string => {
  const { packageName, namingContext } = context;
  const plain = typeof value === 'string' ? toGoStringLiteral(value) : String(value);
  if (namingContext.surface === GoSurface.v2) {
    return isBare ? plain : `${packageName}.${goOptionalHelpers.get(goType) ?? ''}(${plain})`;
  }
  if (typeof value !== 'number') {
    return `${packageName}.F(${plain})`;
  }
  return `${packageName}.F(${goType === 'int64' ? `int64(${plain})` : value.toFixed(6)})`;
};
