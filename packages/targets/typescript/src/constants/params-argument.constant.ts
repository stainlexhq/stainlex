import {
  type IMethodModel,
  type IModelTypeReference,
  type IParameterModel,
  isParameterRequiredInSignature,
  isParamsField,
  isPositionalArgument,
  type IUnionTypeReference,
  jsonMediaType,
  ParameterLocation,
  toMediaTypeEssence,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import type { IParamsArgumentSource } from '../interfaces/i-params-argument-source.js';
import { mixedParamsArgument, paramsArgumentByLocation } from './params-argument-names.constant.js';
import { isUnconfiguredEventStream, resolveSplitParamsBase } from './streaming-method.constant.js';
import { typescriptTarget } from './typescript-target.constant.js';

/**
 * Lists where a params object's fields travel: the places of its params fields (`isParamsField`),
 * and the body when it composes models. The one place every writer rule about the params argument
 * reads them from.
 *
 * @param parameters - the method's parameters; positional ones are not params fields.
 * @param composedModels - the models the body composes, `IMethodModel.paramsComposedModels`.
 * @returns each location once, in first-seen order; empty when there is no params object.
 */
export const listParamsLocations = (
  parameters: readonly IParameterModel[],
  composedModels: readonly IModelTypeReference[],
): ParameterLocation[] => [
  ...new Set([
    ...parameters.filter(isParamsField).map(({ location }) => location),
    ...(composedModels.length > 0 ? [ParameterLocation.body] : []),
  ]),
];

/**
 * Whether the spec requires the body a method's params argument carries (`required: true`), which makes
 * the argument required even when none of its fields is: hypeman-ts `22f83f9d`
 * `src/resources/instances/instances.ts:52,177` and grid-js-sdk `f876a478` `src/resources/config.ts:46`.
 * A method with a positional body field keeps its params argument optional as before: the pinned
 * evidence has no such method, so how Stainless writes one is UNCONFIRMED.
 *
 * @param method - the method.
 * @returns `true` when the body is required and travels in the params argument.
 */
export const isParamsBodyRequired = (method: IMethodModel): boolean =>
  method.isRequestBodyRequired &&
  !method.parameters.some(
    (parameter) => parameter.location === ParameterLocation.body && isPositionalArgument(parameter),
  ) &&
  listParamsLocations(method.parameters, method.paramsComposedModels).includes(
    ParameterLocation.body,
  );

/**
 * Whether a parameter is a query parameter written with `content: application/json`, which OpenAPI
 * sends as one JSON string (ruling M2-Q46, D79). It is read as a local, then sent
 * `JSON.stringify`d, so a params argument holding one is destructured.
 *
 * @param parameter - the parameter.
 * @returns `true` for a JSON-content query parameter.
 */
export const isJsonContentQuery = ({ location, contentMediaType }: IParameterModel): boolean =>
  location === ParameterLocation.query &&
  contentMediaType !== null &&
  toMediaTypeEssence(contentMediaType) === jsonMediaType;

/**
 * Whether the params argument is destructured in the method: its fields travel in more than one
 * place, one of them builds the path or is a header (read as a local, then sent through `toString()`),
 * or one is renamed (`IParameterModel.name`), so it is sent under its wire name, or one is a
 * JSON-content query parameter (`isJsonContentQuery`).
 *
 * @param locations - `listParamsLocations`.
 * @param fields - the params fields (`isParamsField`).
 * @returns `true` for a destructured `params` argument; `false` for `body` or `query`.
 */
export const isParamsDestructured = (
  locations: readonly ParameterLocation[],
  fields: readonly IParameterModel[],
): boolean =>
  locations.length > 1 ||
  locations.includes(ParameterLocation.path) ||
  locations.includes(ParameterLocation.header) ||
  fields.some((field) => field.name !== field.wireName || isJsonContentQuery(field));

/**
 * Finds the params field that holds a JSON body sent whole: the body the SDK model moved into the
 * params object beside a path or header field (`placeWholeBody`, CF-M2c 1). It is bound to its own
 * local and sent as the body itself, never spread into a `...body` rest, which would send the
 * array wrapped as `{ body: [...] }`.
 *
 * @param method - the method.
 * @returns the field, or `undefined` when the body is not sent whole from the params object.
 */
export const findWholeBodyField = (method: IMethodModel): IParameterModel | undefined =>
  method.parameters.find(
    (parameter) =>
      isParamsField(parameter) &&
      parameter.location === ParameterLocation.body &&
      parameter.wireName === method.bodyParameterName,
  );

/**
 * Finds the union a whole body spreads into per-variant params types, as Cloudflare's SDK writes
 * `ApplicationCreateParams` (CF-M2c 2, read at `cloudflare-typescript@6dbe1fc4`,
 * `zero-trust/access/applications/applications.ts`): a union of `<Params>.<Variant>` interfaces,
 * each holding its variant's fields and the other params fields, sent as the `...body` rest. The
 * SDK model decides it (`IMethodModel.isBodySpread`), so the README example agrees.
 *
 * @param method - the method.
 * @returns the union, or `null` when the body is not spread.
 */
export const findSpreadBodyUnion = (method: IMethodModel): IUnionTypeReference | null => {
  const wholeBody = findWholeBodyField(method);
  return method.isBodySpread && wholeBody?.type.kind === TypeReferenceKind.union
    ? wholeBody.type
    : null;
};

/**
 * Whether a method's params types are the dual-mode split (F14) whose `<Base>NonStreaming` and
 * `<Base>Streaming` its file re-declares in namespace `<Base>` through its own module, as AN's
 * `messages.ts` does (`import * as MessagesAPI from './messages'`; AN-M2b 10).
 *
 * @param method - a method that declares its types.
 * @returns `true` for a dual-mode method with a params type whose body is not spread.
 */
export const hasModeAliases = (method: IMethodModel): boolean =>
  method.paramsTypeName !== null &&
  findSpreadBodyUnion(method) === null &&
  resolveSplitParamsBase(method) !== null;

/**
 * Finds the parameter whose local the request sends as the body itself: the positional argument
 * holding a body sent whole, or the params field holding one (`findWholeBodyField`) unless it
 * spreads into its variants (`findSpreadBodyUnion`), which is sent as the `...body` rest instead.
 *
 * @param method - the method.
 * @returns the parameter, or `undefined` when no local is sent as the body.
 */
export const findSentWholeBody = (method: IMethodModel): IParameterModel | undefined =>
  method.parameters.find(
    ({ isPositional, location, wireName }) =>
      (isPositional || !method.isBodySpread) &&
      location === ParameterLocation.body &&
      wireName === method.bodyParameterName,
  );

/**
 * Writes a spread body's value as entries of the params object (`findSpreadBodyUnion`): the chosen
 * variant's object literal without its braces, beside the other fields, as Cloudflare's tests pass
 * them (`tests/api-resources/zero-trust/access/applications/applications.test.ts`, `create`).
 *
 * @remarks
 * It reads the rendered text, which `TestValueService` writes as a bare `{ key: value, … }` literal
 * for an object, with no comment around it. Any other text, should that change, is spread as it
 * is (`...value`), which still type-checks and sends the same body.
 *
 * @param value - the body's test value, as TypeScript: an object literal for an object variant.
 * @returns the entries; none for an empty object, and the value spread for any other text.
 */
export const renderSpreadBodyEntries = (value: string): string[] => {
  if (!value.startsWith('{') || !value.endsWith('}')) {
    return [`...${value}`];
  }
  const entries = value.slice(1, -1).trim();
  return entries === '' ? [] : [entries];
};

/**
 * Lists the params fields a destructured `params` argument binds to locals: each path field, each
 * header field, each query field beside a body, each JSON-content query field, each renamed
 * field, and the field holding a body sent whole (`findWholeBodyField`), unless it spreads
 * (`findSpreadBodyUnion`) into the `...body` rest. The one rule both the
 * local-name refusal and
 * the request writer read, so the locals the refusal checks are the locals the method declares.
 *
 * @param method - the method.
 * @returns the bound fields, in SDK model order; none when the argument is not destructured.
 */
export const listBoundFields = (method: IMethodModel): IParameterModel[] => {
  const fields = method.parameters.filter(isParamsField);
  const locations = listParamsLocations(method.parameters, method.paramsComposedModels);
  if (!isParamsDestructured(locations, fields)) {
    return [];
  }
  const hasBody = locations.includes(ParameterLocation.body);
  const wholeBody = findSpreadBodyUnion(method) === null ? findWholeBodyField(method) : undefined;
  return fields.filter(
    (field) =>
      field === wholeBody ||
      field.location === ParameterLocation.path ||
      field.location === ParameterLocation.header ||
      (hasBody && field.location === ParameterLocation.query) ||
      field.name !== field.wireName ||
      isJsonContentQuery(field),
  );
};

/**
 * Whether the writer can place a parameter sent in a location: a path parameter builds the path, a
 * header is sent through `buildHeaders`, and the others have a params argument name
 * (`paramsArgumentByLocation`). A cookie is not written yet (F19, phase 2).
 *
 * @param location - where the parameter travels.
 * @returns `true` for a location the writer places.
 */
export const isParamsLocationWritten = (location: ParameterLocation): boolean =>
  location === ParameterLocation.path ||
  location === ParameterLocation.header ||
  paramsArgumentByLocation.has(location);

/**
 * Names a method's params argument, or returns `null` when there is none: `body` or `query` when
 * every field travels there, else `params`, which the request destructures (a header field always
 * is).
 *
 * @param subject - the method, for the error message.
 * @param method - the method.
 * @returns the argument's name.
 * @throws UnwritableSdkModelException for params sent where no argument places them, which
 *   `MethodShapeService.listMethodShapes` lists first.
 */
export const resolveParamsArgument = (subject: string, method: IMethodModel): string | null => {
  const locations = listParamsLocations(method.parameters, method.paramsComposedModels);
  const [location] = locations;
  if (location === undefined) {
    return null;
  }
  const unplaced = locations.filter((candidate) => !isParamsLocationWritten(candidate));
  const fields = method.parameters.filter(isParamsField);
  const argument = isParamsDestructured(locations, fields)
    ? mixedParamsArgument
    : paramsArgumentByLocation.get(location);
  if (unplaced.length > 0 || argument === undefined) {
    throw new UnwritableSdkModelException(
      typescriptTarget,
      subject,
      `params sent in ${locations.join(' and ')}`,
    );
  }
  return argument;
};

/**
 * Writes a method's positional arguments. One the caller may leave out is `name?: T`, or
 * `name: T | undefined` before a required argument, which TypeScript does not allow after `?`.
 *
 * @param parameters - the positional parameters, in order.
 * @param isParamsRequired - whether the params argument, which follows them, is required.
 * @param describe - gives a parameter's argument name and its type, as TypeScript.
 * @returns the arguments, in order.
 */
export const renderPositionalSignature = (
  parameters: readonly IParameterModel[],
  isParamsRequired: boolean,
  describe: (parameter: IParameterModel) => readonly [string, string],
): string[] =>
  parameters.map((parameter, index) => {
    const [name, type] = describe(parameter);
    if (isParameterRequiredInSignature(parameter)) {
      return `${name}: ${type}`;
    }
    const isRequiredLater =
      isParamsRequired ||
      parameters.slice(index + 1).some((later) => isParameterRequiredInSignature(later));
    return isRequiredLater ? `${name}: ${type} | undefined` : `${name}?: ${type}`;
  });

/**
 * Writes a method's params argument. It defaults to `{}` when the caller need not pass it, and then
 * also takes `null`, except on an unconfigured event stream (`IParamsArgumentSource.method`, H-M7 5).
 *
 * @param subject - the method, for the error message.
 * @param source - the params type's name, the argument's name, whether the caller must pass it and
 *   the method.
 * @returns the argument as TypeScript.
 * @throws UnwritableSdkModelException as a narrowing guard only: a method with params always has a
 *   params type name (`MethodTypeNamingService.claimParamsTypeName`), so no finding lists it.
 */
export const renderParamsArgument = (subject: string, source: IParamsArgumentSource): string => {
  const { paramsTypeName, paramsArgument, isParamsRequired, method } = source;
  if (paramsTypeName === null) {
    throw new UnwritableSdkModelException(
      typescriptTarget,
      subject,
      'non-positional parameters without a params type name',
    );
  }
  if (isParamsRequired) {
    return `${paramsArgument}: ${paramsTypeName}`;
  }
  const nullType = isUnconfiguredEventStream(method) ? '' : ' | null';
  return `${paramsArgument}: ${paramsTypeName}${nullType} | undefined = {}`;
};

/**
 * Writes the value of one request option: the object the caller's fields are in, alone or spread
 * into an object with the entries the SDK adds.
 *
 * @param base - the expression of the object the caller's fields are in, or `null` when none is.
 * @param extras - the `key: value` entries the SDK adds.
 * @returns the value, or `null` when there is neither a base nor an extra.
 */
export const renderPlaceValue = (base: string | null, extras: readonly string[]): string | null =>
  extras.length === 0
    ? base
    : `{ ${[...(base === null ? [] : [`...${base}`]), ...extras].join(', ')} }`;

/**
 * Writes one request option: the object a place's fields are in, with the entries the SDK adds
 * (`renderPlaceValue`).
 *
 * @param place - the option's name, `query` or `body`.
 * @param base - the expression of the object the caller's fields are in, or `null` when none is.
 * @param extras - the `key: value` entries the SDK adds.
 * @returns the option, or none when there is neither a base nor an extra.
 */
export const renderPlaceEntry = (
  place: string,
  base: string | null,
  extras: readonly string[],
): string[] => {
  const value = renderPlaceValue(base, extras);
  return value === null ? [] : [value === place ? place : `${place}: ${value}`];
};

/**
 * Joins a generated test call's positional arguments and its params object's entries. With no
 * entry, the params object is left out, unless its argument is required: a dual-mode stream's (F14),
 * or one carrying a required body (`isParamsBodyRequired`, as hypeman-ts `22f83f9d`
 * `tests/api-resources/instances/instances.test.ts:245` passes `{}`), so it passes `{}`.
 *
 * @param method - the method under test.
 * @param positional - the positional arguments.
 * @param entries - the params object's entries.
 * @returns the arguments, in order.
 */
export const toCallArguments = (
  method: IMethodModel,
  positional: readonly string[],
  entries: readonly string[],
): string[] => {
  if (entries.length > 0) {
    return [...positional, `{ ${entries.join(', ')} }`];
  }
  const isParamsRequired = resolveSplitParamsBase(method) !== null || isParamsBodyRequired(method);
  return isParamsRequired ? [...positional, '{}'] : [...positional];
};
