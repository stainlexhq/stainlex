import {
  type IMethodModel,
  type IModelDefinition,
  type IResourceModel,
  type ISdkModel,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { typescriptTarget } from './typescript-target.constant.js';
import { hasWrittenWebSocketMethod } from './web-socket-method.constant.js';

/**
 * Whether a declared model is sent in a query string as more than one plain value: an object model,
 * or one whose non-object type is (`isNonPrimitiveQueryType`).
 *
 * @param name - the model's type name.
 * @param models - the declared models.
 * @param visitedModels - the models already on the path, so a model that refers to itself ends.
 */
function isNonPrimitiveQueryModel(
  name: string,
  models: readonly IModelDefinition[],
  visitedModels: ReadonlySet<string>,
): boolean {
  const definition = models.find((model) => model.name === name);
  if (definition === undefined || visitedModels.has(name)) {
    return false;
  }
  return (
    definition.nonObjectType === null ||
    isNonPrimitiveQueryType(definition.nonObjectType, models, new Set([...visitedModels, name]))
  );
}

/**
 * Whether a type is sent in a query string as more than one plain value: an object, a map, a
 * declared object model, an array of any of those, or a union with such a variant.
 *
 * @param type - the parameter's type.
 * @param models - the declared models, which a model reference is resolved against.
 * @param visitedModels - the models already on the path, so a model that refers to itself ends.
 * @returns `true` for an object-like type; `false` for a scalar, an enum, a constant, or an array
 *   of those.
 */
function isNonPrimitiveQueryType(
  type: TypeReference,
  models: readonly IModelDefinition[],
  visitedModels: ReadonlySet<string>,
): boolean {
  switch (type.kind) {
    case TypeReferenceKind.object:
      return true;
    case TypeReferenceKind.array:
      return isNonPrimitiveQueryType(type.items, models, visitedModels);
    case TypeReferenceKind.union:
      return type.variants.some((variant) =>
        isNonPrimitiveQueryType(variant.type, models, visitedModels),
      );
    case TypeReferenceKind.model:
      return isNonPrimitiveQueryModel(type.name, models, visitedModels);
    case TypeReferenceKind.primitive:
    case TypeReferenceKind.enum:
    case TypeReferenceKind.constant:
      return false;
  }
}

/**
 * Whether one written method has a non-primitive query parameter, sent by `style` rather than as
 * one JSON string (`content`).
 */
const hasNonPrimitiveQueryParameter = (
  { parameters, excludedTargets }: IMethodModel,
  models: readonly IModelDefinition[],
): boolean =>
  !excludedTargets.includes(typescriptTarget) &&
  parameters.some(
    (parameter) =>
      parameter.location === ParameterLocation.query &&
      parameter.contentMediaType === null &&
      !parameter.excludedTargets.includes(typescriptTarget) &&
      isNonPrimitiveQueryType(parameter.type, models, new Set()),
  );

/** The kinds of type that are one plain value whatever they hold. */
const plainValueKinds: readonly TypeReferenceKind[] = [
  TypeReferenceKind.enum,
  TypeReferenceKind.constant,
];

/**
 * Whether a declared model is sent in a query string as one plain value (`isScalarQueryType`).
 *
 * @param name - the model's type name.
 * @param models - the declared models.
 * @param visitedModels - the models already on the path, so a model that refers to itself ends.
 */
function isScalarQueryModel(
  name: string,
  models: readonly IModelDefinition[],
  visitedModels: ReadonlySet<string>,
): boolean {
  const nonObjectType = models.find((model) => model.name === name)?.nonObjectType ?? null;
  return (
    nonObjectType !== null &&
    !visitedModels.has(name) &&
    isScalarQueryType(nonObjectType, models, new Set([...visitedModels, name]))
  );
}

/**
 * Whether a type is sent in a query string as one plain value: a scalar, an enum, a constant, a union
 * of those, or a declared model of one. A value with no type may hold anything, so it is not.
 *
 * @param type - the parameter's type.
 * @param models - the declared models, which a model reference is resolved against.
 * @param visitedModels - the models already on the path, so a model that refers to itself ends.
 */
function isScalarQueryType(
  type: TypeReference,
  models: readonly IModelDefinition[],
  visitedModels: ReadonlySet<string>,
): boolean {
  if (type.kind === TypeReferenceKind.union) {
    return type.variants.every((variant) => isScalarQueryType(variant.type, models, visitedModels));
  }
  if (type.kind === TypeReferenceKind.model) {
    return isScalarQueryModel(type.name, models, visitedModels);
  }
  return type.kind === TypeReferenceKind.primitive
    ? type.primitive !== PrimitiveKind.unknown
    : plainValueKinds.includes(type.kind);
}

/**
 * Whether one method never hands the query encoder more than plain values: it sends no form-urlencoded
 * body, which goes through the same encoder, and each query parameter is one plain value or one JSON
 * string (`content`).
 */
const isQueryScalar = (
  { parameters, excludedTargets, requestEncoding }: IMethodModel,
  models: readonly IModelDefinition[],
): boolean =>
  excludedTargets.includes(typescriptTarget) ||
  (requestEncoding !== RequestEncoding.formUrlEncoded &&
    parameters
      .filter(({ location }) => location === ParameterLocation.query)
      .every(
        ({ contentMediaType, excludedTargets: parameterExclusions, type }) =>
          contentMediaType !== null ||
          parameterExclusions.includes(typescriptTarget) ||
          isScalarQueryType(type, models, new Set()),
      ));

/**
 * Lists the methods of some written resources and of theirs below. A resource TypeScript leaves out
 * takes its sub-resources with it, as the layout does.
 */
const listResourceMethods = (resources: readonly IResourceModel[]): IMethodModel[] =>
  resources
    .filter(({ excludedTargets }) => !excludedTargets.includes(typescriptTarget))
    .flatMap((resource) => [...resource.methods, ...listResourceMethods(resource.subresources)]);

/**
 * Whether the TypeScript SDK vendors qs (`internal/qs`, a fork of neoqs under its BSD-3 licence) and
 * encodes its query strings through it: the one rule that decides whether `internal/qs` ships,
 * `internal/utils/query.ts` is the qs encoder, and `tests/stringifyQuery.test.ts` tests that encoder.
 *
 * @param model - the SDK model, as the pipeline builds it.
 * @returns `true` when a written method, on the client or on a written resource at any depth, has a
 *   query parameter whose type is an object, a map, a declared object model, an array of those, or
 *   a union with such a variant.
 * @remarks
 * The trigger is UNCONFIRMED (D38), inferred from three pins: hypeman-ts `22f83f9d` has `deepObject`
 * query parameters (`tags`, a map) and ships `src/internal/qs/`; anthropic-sdk-typescript 0.85.0 and
 * believe-typescript `e335bef3` have only primitive query parameters (scalars, enums and arrays of
 * them) and ship no qs (believe's `src/internal/utils/query.ts` is a "re-implementation of
 * `qs.stringify` for primitive types").
 *
 * A query parameter typed `PrimitiveKind.unknown` (a schema with no type) does not trigger qs: it is a
 * primitive reference, and none of the three pins ships qs for one, so the runtime encoder keeps it.
 */
export const isQueryStringLibraryShipped = (model: ISdkModel): boolean =>
  [...model.client.methods, ...listResourceMethods(model.resources)].some((method) =>
    hasNonPrimitiveQueryParameter(method, model.models),
  );

/**
 * Whether the TypeScript SDK ships the scalar query encoder, which throws for an array, an object or a
 * date: the one rule that decides whether `internal/utils/query.ts` and its test are that encoder's.
 *
 * @param model - the SDK model, as the pipeline builds it.
 * @returns `true` when no written method gives the encoder more than plain values and no written
 *   websocket method builds its URL through it. Never `true` with `isQueryStringLibraryShipped`.
 * @remarks
 * The trigger is UNCONFIRMED (D38), the other side of the qs one: the pins without an object query
 * parameter (anthropic-sdk-typescript 0.85.0, believe-typescript `e335bef3`, isaacus-typescript
 * `3c85fd30`) ship an encoder "for primitive types", and isaacus's own test holds it to throwing for
 * `[]`, `{}` and a date. An SDK with an array of plain values in its query keeps the runtime's encoder:
 * no pin's test shows such an API, and the scalar one would refuse the SDK's own calls.
 */
export const isScalarQueryEncoderShipped = (model: ISdkModel): boolean =>
  !hasWrittenWebSocketMethod(model) &&
  [...model.client.methods, ...listResourceMethods(model.resources)].every((method) =>
    isQueryScalar(method, model.models),
  );
