import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';

/** The v1 Go type of an unknown value (`goUnknownTypes`). */
const goV1UnknownType = 'interface{}';

/**
 * The Go type of an unknown value (`PrimitiveKind.unknown`: a schema with no type, or a map's
 * `additionalProperties: true`) on each surface (M18 task 1421): `any` on v2 (`Schema
 * map[string]any`, OG:shared/shared.go:899@a157b3db; `Input any`,
 * A:betamessage.go:4108@80df704) and `interface{}` on v1 (`Result map[string]interface{}`,
 * K:integrationcensus.go:46@4b86a0d; `Amounts interface{}`, L:accountactivity.go:144@008aeaf).
 */
const goUnknownTypes: ReadonlyMap<GoSurface, string> = new Map([
  [GoSurface.v2, 'any'],
  [GoSurface.v1, goV1UnknownType],
]);

/**
 * The scalars a v1 method's `res` points at: `string` (`res *string`, K:audience.go:38@4b86a0d)
 * and an unknown value, `res *interface{}` for a whole untyped `{}` response, UNCONFIRMED (ruling
 * R37, 2026-12-24: no pin returns one; `GoTypeService.toMethodResultType`).
 */
export const goV1ResultScalarTypes: readonly string[] = ['string', goV1UnknownType];

/**
 * Whether a type is an object that says nothing of what it holds: no properties, no map and no
 * composition. `x-stainless-empty-object` alone marks one as empty (openapi-extensions.md).
 */
const isUndescribedObject = (type: TypeReference): boolean =>
  type.kind === TypeReferenceKind.object &&
  !type.isEmptyObject &&
  type.additionalProperties === null &&
  type.properties.length + type.composedModels.length + type.unmergedTypes.length === 0;

/**
 * Whether a type is an unknown value.
 *
 * @param type - a type, or `null` where there is none (a type that is no map has no values).
 * @returns whether it is a `PrimitiveKind.unknown` primitive, or an object that says nothing of what it
 *   holds (UNCONFIRMED in Go: no pin shows one).
 */
export const isGoUnknownType = (type: TypeReference | null): boolean =>
  type !== null &&
  (type.kind === TypeReferenceKind.primitive
    ? type.primitive === PrimitiveKind.unknown
    : isUndescribedObject(type));

/**
 * Whether a type is a primitive other than an unknown value: what a v1 query field may be, as no v1
 * pin sends `interface{}` in a query (`V1TypeService.isWrittenQueryField`).
 *
 * @param type - a type.
 * @returns whether it is a string, number, integer, boolean or file primitive.
 */
export const isKnownPrimitive = (type: TypeReference): boolean =>
  type.kind === TypeReferenceKind.primitive && !isGoUnknownType(type);

/**
 * Writes an unknown value on a surface (`goUnknownTypes`), as a field, a map's values, a list's
 * items or a whole response. A nullable one is the same type, which holds `nil`.
 *
 * @param type - the type.
 * @param surface - the Go surface written.
 * @returns the Go type, or `null` for anything but an unknown value.
 */
export const toGoUnknownType = (type: TypeReference, surface: GoSurface): string | null =>
  isGoUnknownType(type) ? (goUnknownTypes.get(surface) ?? null) : null;

/**
 * Writes a v2 params field of a scalar type: bare when required and not nullable, else
 * `param.Opt[T]` (`ParamTypeService`, H:volume.go:153-157@8dd4897). An unknown value is a bare
 * `any`, required or not, in a JSON body only (`Input any \`json:"input,omitzero"
 * api:"required"\``, A:betamessage.go:4135; `Properties any \`json:"properties,omitzero"\``,
 * A:betamessage.go:7538@80df704); a nullable one, and one in the query string or a multipart body,
 * is refused: no pin shows one (M18 task 1421).
 *
 * @param goType - the scalar's Go type (`GoTypeService.toParamsPrimitiveType`).
 * @param field - the field.
 * @param encoding - the params struct's encoding.
 * @returns the field's Go type, or `null` when v2 does not write it.
 */
export const toV2ScalarFieldType = (
  goType: string,
  field: IGoParamsField,
  encoding: GoParamsEncoding,
): string | null => {
  const { type, isRequired } = field;
  if (isGoUnknownType(type)) {
    return encoding === GoParamsEncoding.json && !type.isNullable ? goType : null;
  }
  return isRequired && !type.isNullable ? goType : `param.Opt[${goType}]`;
};
