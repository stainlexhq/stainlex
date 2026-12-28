import {
  compareOrdinal,
  HttpMethod,
  type IClientModel,
  type IEnvironmentModel,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  type IPropertyModel,
  type IResourceModel,
  type ISecuritySchemeModel,
  isParameterFilledBySdk,
  ParameterLocation,
  RequestEncoding,
  SecuritySchemeKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { goTarget, sharedResourceName } from './go-target.constant.js';

/**
 * The owner every shape the Go skeleton refuses names: F23's writer, built in M5 (phase 2 plan).
 */
export const goShapeOwner = 'F23 (M5)';

/**
 * The owner of what the M5 design re-owns for want of a source (§5): the six `Config/NotYetHonoured`
 * options of §3.2, among them `x-stainless-nominal` and `x-stainless-go-rename-response-model`.
 */
export const goPhase3Owner = 'phase 4, re-check on new evidence';

/**
 * The HTTP verbs the skeleton writes, through `http.Method<Verb>` (H:image.go:53@8dd4897); the rest
 * are refused.
 */
export const writtenHttpMethods: ReadonlyMap<HttpMethod, string> = new Map([
  [HttpMethod.get, 'http.MethodGet'],
  [HttpMethod.post, 'http.MethodPost'],
  [HttpMethod.put, 'http.MethodPut'],
  [HttpMethod.patch, 'http.MethodPatch'],
  [HttpMethod.delete, 'http.MethodDelete'],
]);

/**
 * The `http.Method<Verb>` constant of a method the shape finder let through.
 *
 * @param method - a written method.
 * @returns the constant, for example `http.MethodGet`.
 * @throws UnwritableSdkModelException for a verb the skeleton refuses (a missed shape).
 */
export const requireHttpMethodConstant = (method: IMethodModel): string => {
  const constant = writtenHttpMethods.get(method.httpMethod);
  if (constant === undefined) {
    throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its HTTP verb');
  }
  return constant;
};

/**
 * The direct sub-resources of a written resource the Go target writes, each with its path: those
 * not excluded from it, in config order (H:instance.go:31-36@8dd4897).
 *
 * @param resources - a resource's sub-resources, or the SDK model's top-level resources.
 * @param parentPath - the names that reach them: empty for the top-level resources.
 * @returns the written resources.
 */
export const listWrittenChildResources = (
  resources: readonly IResourceModel[],
  parentPath: readonly string[] = [],
): IGoWrittenResource[] =>
  resources
    .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
    .map((resource) => ({ ...resource, resourcePath: [...parentPath, resource.name] }));

/**
 * The resources the Go target writes, each with its path: the top-level ones not excluded from it,
 * in config order, each followed by its written sub-resources, depth first. Every resource is a
 * service and a file of its own (H:instance.go, instancevolume.go@8dd4897;
 * L:card.go, cardbalance.go@008aeaf); only the top-level ones are fields of the client.
 *
 * @param resources - the SDK model's resources, or a written resource's sub-resources.
 * @param parentPath - the names that reach them: empty for the top-level resources.
 * @returns the written resources.
 */
export const listWrittenResources = (
  resources: readonly IResourceModel[],
  parentPath: readonly string[] = [],
): IGoWrittenResource[] =>
  listWrittenChildResources(resources, parentPath).flatMap((resource) => [
    resource,
    ...listWrittenResources(resource.subresources, resource.resourcePath),
  ]);

/**
 * Whether a declared model is declared in a written resource: its resource path is the resource's
 * whole path, so a sub-resource's models are in the sub-resource's file (A's `beta.messages`
 * models in `betamessage.go`, A@80df704).
 *
 * @param definition - a declared model.
 * @param resource - a written resource.
 * @returns whether the resource declares it.
 */
export const isDeclaredInResource = (
  { resourcePath }: Pick<IModelDefinition, 'resourcePath'>,
  resource: Pick<IGoWrittenResource, 'resourcePath'>,
): boolean =>
  resourcePath.length === resource.resourcePath.length &&
  resourcePath.every((name, index) => name === resource.resourcePath[index]);

/**
 * Whether the Go target writes an environment's function: one whose URL holds no `{variable}`, as
 * no pin shows how a variable is filled (`GoClientOptionsService`).
 *
 * @param environment - a client environment.
 * @returns whether it is written.
 */
export const isWrittenEnvironment = ({ baseUrl }: Pick<IEnvironmentModel, 'baseUrl'>): boolean =>
  !baseUrl.includes('{');

/**
 * Whether the client sends each operation only the credentials its own security lists (F11
 * contract 5): per-endpoint security is on and the client has a scheme to select. Each method then
 * gives `requestconfig.WithSecurity` its alternatives, and `internal/requestconfig/security.go`
 * picks one (M5c task 458-P, UNCONFIRMED: no pinned Go SDK has per-endpoint security).
 *
 * @param client - the client model.
 * @returns whether the selection is written.
 */
export const hasSecuritySelection = ({
  isPerEndpointSecurity,
  securitySchemes,
}: Pick<IClientModel, 'isPerEndpointSecurity' | 'securitySchemes'>): boolean =>
  isPerEndpointSecurity && securitySchemes.length > 0;

/**
 * The standard methods a resource writes first, in the order the pinned SDKs declare them: `create`,
 * `retrieve`, `update`, `list`, `delete`. A method named otherwise (`get` among them) is not standard.
 */
const standardMethodOrder: readonly string[] = ['create', 'retrieve', 'update', 'list', 'delete'];

/**
 * Orders two methods as the Go SDKs declare them: the standard methods first, in
 * {@link standardMethodOrder}, then every other method by its config name, ordinal.
 *
 * @param left - one method.
 * @param right - the other.
 * @returns a negative number when `left` is declared first.
 */
const compareMethodOrder = (left: IMethodModel, right: IMethodModel): number => {
  const rank = (method: IMethodModel): number => {
    const standardRank = standardMethodOrder.indexOf(method.name);
    return standardRank === -1 ? standardMethodOrder.length : standardRank;
  };
  const byRank = rank(left) - rank(right);
  return byRank === 0 ? compareOrdinal(left.name, right.name) : byRank;
};

/**
 * The methods of a resource the Go target writes: those not excluded from it, in the order the Go
 * SDKs declare them, not the config's. O writes `Get` before `List` for a config of `list`, `retrieve`
 * (O:arrivalanddeparture.go:42,54@f279718; O's only resource with two methods, the config in
 * test/fixtures/config/real/OneBusAway-sdk-config). L writes `New Get Update List Delete`, then the
 * others (L:card.go:53-363@008aeaf). H's config is `list create get update delete standby restore fork
 * start stop logs stat stats wait` (test/fixtures/config/real/kernel-hypeman-9f6b1712/stainless.yml) and
 * its file `New Update List Delete Fork Get LogsStreaming Restore Standby Start Stat Stats Stop Wait`
 * (H:instance.go@8dd4897): the standard four first, then every other method alphabetically, `get` among
 * them. K agrees, `List Delete AddSubscriptions DeleteSubscriptions Get GetChannelData … Set`
 * (K:object.go@4b86a0d), and so does A, `New Get List Delete Cancel ResultsStreaming`
 * (A:messagebatch.go@80df704). L's and K's configs are not in the cache, so their own config names are
 * inferred from the Go names, and `retrieve` placed second from L and A.
 *
 * @param methods - a resource's methods.
 * @returns the written methods.
 */
export const listWrittenMethods = (methods: readonly IMethodModel[]): IMethodModel[] =>
  methods
    .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
    .sort(compareMethodOrder);

/**
 * A method's path parameters the SDK does not fill itself, in path order: the positional arguments
 * and the v2 path fields together, as the empty checks and `fmt.Sprintf` read them
 * (H:instancevolume.go:39-47@8dd4897).
 *
 * @param method - a written method.
 * @returns the parameters.
 */
export const listPathParameters = (method: IMethodModel): IParameterModel[] =>
  method.parameters
    .filter(
      (parameter) =>
        parameter.location === ParameterLocation.path && !isParameterFilledBySdk(parameter),
    )
    .sort(
      (first, second) =>
        method.path.indexOf(`{${first.wireName}}`) - method.path.indexOf(`{${second.wireName}}`),
    );

/**
 * A method's path arguments, in path order: its positional path parameters. By default only the
 * last path parameter is positional (the SDK model's rule), as `Attach(ctx, volumeID string, …)`
 * shows (H:instancevolume.go:38@8dd4897); a config's `positional_params` can keep more.
 *
 * @param method - a written method.
 * @returns the parameters.
 */
export const listPathArguments = (method: IMethodModel): IParameterModel[] =>
  listPathParameters(method).filter(({ isPositional }) => isPositional);

/**
 * A v2 method's path fields: its path parameters that are not positional, each a required field of
 * the params struct, `ID string \`path:"id" api:"required" json:"-"\``, ahead of every other field
 * (H:instancevolume.go:70, 87@8dd4897; `SkillID`, A:betaskillversion.go:338@80df704). v1 refuses
 * them: L keeps both of a method's path parameters positional (L:cardfinancialtransaction.go:41@008aeaf).
 *
 * @remarks
 * UNCONFIRMED: three or more path parameters, two or more of them fields. The pins show two path
 * parameters only; each field here follows the pinned two-parameter rule, in path order.
 *
 * @param method - a written method.
 * @returns the parameters, in path order.
 */
export const listPathFields = (method: IMethodModel): IParameterModel[] =>
  listPathParameters(method).filter(
    ({ isPositional, excludedTargets }) => !isPositional && !excludedTargets.includes(goTarget),
  );

/**
 * Whether a parameter is the body field a dual-mode streaming method's `param_discriminator` names
 * (F14). A Go params struct has no such field: the non-streaming method leaves it out and its
 * `<Method>Streaming` twin sets it through `option.WithJSONSet(<name>, true)`, so one params type
 * serves both (A:message.go:55-91@80df704; `MessageNewParams` has no `stream` field, :9089). Every
 * field list below drops it, so the struct, the driver's arguments and the name checks agree.
 *
 * @param method - a written method.
 * @param parameter - one of its parameters.
 * @returns whether it is the stream switch.
 */
export const isStreamSwitch = (method: IMethodModel, parameter: IParameterModel): boolean =>
  parameter.location === ParameterLocation.body &&
  method.streaming !== null &&
  parameter.wireName === method.streaming.paramDiscriminator;

/**
 * Finds the JSON body a method sends whole as a list or a map, on both surfaces: the body parameter
 * `IMethodModel.bodyParameterName` names, of a non-nullable array or object. Its params struct holds
 * it as one field named for the parameter, marshalled as the body itself.
 *
 * @remarks
 * - **A list named by `body_param_name`** (M18 task 1334, design 2 §8.5, U-7): on v1
 *   `Items []UserParam` tagged `json:"items,required"`, sent by `apijson.MarshalRoot(r.Items)`
 *   (WG:user.go:86, 177-182@21c4647e, whose config names the body `items`,
 *   test/fixtures/config/real/stainless-docs-platform-pet-store/stainless.yml:83); on v2 in the
 *   form v2 holds a model body whole (`findWholeBodyModelName`), UNCONFIRMED: no v2 pin has one.
 *   WG tags it `required` though the upstream Petstore body is optional, so the tag does not follow
 *   the body's requiredness.
 * - **A list or a map with no `body_param_name`** (M18 task 1425): the field is named after the
 *   default name `body`, `Body`, whether the body is positional or the last params field beside a
 *   path field (`IParameterModel.isPositional`). A map is `map[string]<Model>Param`, by the analogy
 *   of K's named map of params forms (`InlinePreferenceSetRequestParam
 *   map[string]PreferenceSetRequestParam`, K:recipientpreference.go:34@4b86a0d), UNCONFIRMED on v1, U-44. UNCONFIRMED, U-43: no Go
 *   pin sends a map body whole or names an unnamed body `Body` (controller ruling R37).
 * - An object body that is no map is held the same way, and its type rule then refuses it.
 *
 * @param method - a written method.
 * @returns the body parameter, or `null` when the method sends no list or map whole.
 */
export const findWholeBody = (method: IMethodModel): IParameterModel | null =>
  method.requestEncoding === RequestEncoding.json
    ? (method.parameters.find(
        ({ location, name, type }) =>
          location === ParameterLocation.body &&
          name === method.bodyParameterName &&
          (type.kind === TypeReferenceKind.array || type.kind === TypeReferenceKind.object) &&
          !type.isNullable,
      ) ?? null)
    : null;

/**
 * Whether a body parameter is a field of its method's params struct: one of its named body fields,
 * or the list or map it sends whole (`findWholeBody`). Any other positional body is an argument of its own
 * (`findRawBody`) or refused.
 *
 * @param method - a written method.
 * @param parameter - one of its parameters.
 * @returns whether it is a body field.
 */
export const isBodyFieldParameter = (method: IMethodModel, parameter: IParameterModel): boolean =>
  parameter.location === ParameterLocation.body &&
  (!parameter.isPositional || parameter === findWholeBody(method));

/**
 * A method's JSON body fields: its body parameters the SDK does not fill itself and Go does not
 * exclude (`x-stainless-skip`), less a raw body, which is an argument of its own (`findRawBody`,
 * on v1 since M18 task 1335; `isBodyFieldParameter`).
 *
 * @param method - a written method.
 * @returns the parameters, in model order.
 */
export const listBodyFields = (method: IMethodModel): IParameterModel[] =>
  method.parameters.filter(
    (parameter) =>
      isBodyFieldParameter(method, parameter) &&
      !isParameterFilledBySdk(parameter) &&
      !parameter.excludedTargets.includes(goTarget) &&
      !isStreamSwitch(method, parameter),
  );

/**
 * A method's query fields: its query parameters the SDK does not fill itself and Go does not
 * exclude. v2 writes them into the params struct (task 449), and so does v1 (task 457). A query
 * constant the SDK fills is refused on v2 (`ParamTypeService`), as no pin shows one.
 *
 * @param method - a written method.
 * @returns the parameters, in the SDK model's order.
 */
export const listQueryFields = (method: IMethodModel): IParameterModel[] =>
  method.parameters.filter(
    (parameter) =>
      parameter.location === ParameterLocation.query &&
      !isParameterFilledBySdk(parameter) &&
      !parameter.excludedTargets.includes(goTarget),
  );

/**
 * The declared model a v2 method's JSON body is held whole as: the model the body is a `$ref` to
 * (`IMethodModel.bodyModelName`). Its params struct then holds one field, the model's params form
 * named for the model, and marshals it as the body (H's `InstanceStandbyParams.StandbyInstanceRequest`,
 * `InstanceSnapshotScheduleUpdateParams.SetSnapshotScheduleRequest` and
 * `ResourceReclaimMemoryParams.MemoryReclaimRequest`, H:instance.go:1781-1788,
 * instancesnapshotschedule.go:83-93, resource.go:380-390@8dd4897; task 639). Exactly H's three
 * bodies that are a `$ref` to a model the config declares are held whole; its bodies that are a
 * `$ref` to an undeclared schema are flattened (`InstanceNewParams` for `CreateInstanceRequest`). A
 * declares no body's schema as a model. v1 has no pin, so its bodies stay flattened.
 *
 * @param method - a written v2 method.
 * @returns the model's name, or `null` when the body is not held whole.
 */
export const findWholeBodyModelName = (method: IMethodModel): string | null =>
  method.requestEncoding === RequestEncoding.json ? method.bodyModelName : null;

/**
 * The models v2 holds a method's body as whole (`findWholeBodyModelName`), across the client's and
 * every written resource's methods, each once, in method order.
 *
 * @param client - the client.
 * @param resources - the top-level resources.
 * @returns the models' names.
 */
export const listWholeBodyModelNames = (
  client: IClientModel,
  resources: readonly IResourceModel[],
): string[] => [
  ...new Set(
    [
      ...listWrittenMethods(client.methods),
      ...listWrittenResources(resources).flatMap(({ methods }) => listWrittenMethods(methods)),
    ].flatMap((method) => findWholeBodyModelName(method) ?? []),
  ),
];

/**
 * The fields of a v1 method's params struct: its JSON body fields, then its query fields
 * (O:arrivalanddeparture.go:756-789@f279718), then its header fields (`listHeaderFields`), last as
 * L's `IdempotencyKey` (L:card.go:1324@008aeaf; M18 task 1331). Body and query fields together are
 * one JSON struct with `URLQuery` too, v2's form (OG:conversations/item.go:828-852@a157b3db)
 * in v1's, UNCONFIRMED, U-39: no v1 pin has both (M18 task 1420).
 *
 * @param method - a written method.
 * @returns the fields.
 */
export const listV1ParamsFields = (method: IMethodModel): IParameterModel[] => [
  ...listBodyFields(method),
  ...listQueryFields(method),
  ...listHeaderFields(method),
];

/**
 * A v2 method's JSON or multipart body fields, the constants the SDK fills in among them: v2 writes
 * such a constant as an elidable `constant.<Name>` field that marshals its value when left zero
 * (A:message.go:6613-6614@80df704), so it is a field, never dropped. A positional body, the whole
 * body as one argument (`findRawBody`), is not a field; a list or map sent whole (`findWholeBody`)
 * is (`isBodyFieldParameter`, M18 tasks 1334 and 1425).
 *
 * @param method - a written method.
 * @returns the parameters, in the SDK model's order.
 */
export const listV2BodyFields = (method: IMethodModel): IParameterModel[] =>
  method.parameters.filter(
    (parameter) =>
      isBodyFieldParameter(method, parameter) &&
      !parameter.excludedTargets.includes(goTarget) &&
      !isStreamSwitch(method, parameter),
  );

/**
 * Whether a v2 method's params struct carries a body: a body field, or a model the body composes.
 *
 * @param method - a written method.
 * @returns whether it does.
 */
export const hasV2BodyFields = (method: IMethodModel): boolean =>
  listV2BodyFields(method).length > 0 || method.paramsComposedModels.length > 0;

/**
 * A method's header fields, on both surfaces (v1 since M18 task 1331): its header parameters the
 * SDK does not fill itself and Go does not exclude. Each is sent through `option.WithHeaderAdd` per item, never encoded with the body or the
 * query string (A:betamessage.go:55-57@80df704). A header the client sends itself
 * (`IParameterModel.isClientManaged`: a default header or a client option's header, the API key's
 * among them) is no field (task 639): A's spec declares `anthropic-version` and `x-api-key` on its
 * operations (anthropic-04225437-openapi.yml:2358-2370, 2469-2475), and no A params struct holds
 * either (`BetaFileListParams` holds its query fields and `Betas`, A:betafile.go:205-219@80df704);
 * A sends the version from its runtime and the key through `WithAPIKey`
 * (A:internal/requestconfig/requestconfig.go:168, option/requestoption.go:272-276@80df704).
 *
 * @param method - a written method.
 * @returns the parameters, in the SDK model's order.
 */
export const listHeaderFields = (method: IMethodModel): IParameterModel[] =>
  method.parameters.filter(
    (parameter) =>
      parameter.location === ParameterLocation.header &&
      !isParameterFilledBySdk(parameter) &&
      !parameter.isClientManaged &&
      !parameter.excludedTargets.includes(goTarget),
  );

/**
 * Whether a method's body composes declared models, which its params struct embeds beside its own
 * body fields (`GoComposedBodyService`, M8 task 735).
 *
 * @param method - a written method.
 * @returns whether it composes any.
 */
const hasComposedBody = (method: IMethodModel): boolean => method.paramsComposedModels.length > 0;

/**
 * How a v1 method's params struct is encoded: as JSON with body fields, as the query string with
 * query fields, and by neither with header fields alone (`V1StructService.renderParams`, M18 task
 * 1331).
 *
 * @param method - a written method with params fields.
 * @returns the encoding.
 */
export const toV1ParamsEncoding = (method: IMethodModel): GoParamsEncoding => {
  if (listBodyFields(method).length > 0 || hasComposedBody(method)) {
    return GoParamsEncoding.json;
  }
  return listQueryFields(method).length > 0 ? GoParamsEncoding.query : GoParamsEncoding.headers;
};

/**
 * The fields of a v2 method's body or query string: its body fields, then its query fields, in the
 * pin's order (`Items` before `Include`, OG:conversations/item.go:828-836@a157b3db; M18 task
 * 1420). Query fields beside a JSON body are written (`hasQueryBesideBody`); beside a multipart body
 * they are refused (`ParamTypeService.listUnwrittenMethodParams`), as no pin shows one.
 *
 * @param method - a written method.
 * @returns the fields.
 */
export const listEncodedFields = (method: IMethodModel): IParameterModel[] => [
  ...listV2BodyFields(method),
  ...listQueryFields(method),
];

/**
 * The fields of a v2 method's params struct: its path fields, which lead
 * (H:instancevolume.go:69-71@8dd4897; A:betaskillversion.go:334-341@80df704), its body or query
 * fields, then its header fields, which follow every other field in all 26 of A's params structs
 * with one (`BetaFileListParams`, A:betafile.go:205-219@80df704).
 *
 * @param method - a written method.
 * @returns the fields.
 */
export const listParamsFields = (method: IMethodModel): IParameterModel[] => [
  ...listPathFields(method),
  ...listEncodedFields(method),
  ...listHeaderFields(method),
];

/**
 * The fields of a v2 method's params struct that a generated test sets besides its path fields:
 * the SDK sends constants itself, and a body held whole is recorded rather than set.
 *
 * @param method - a written method.
 * @param isBodyWhole - whether the body is held whole as one model (`findWholeBodyModelName`).
 * @returns the fields, in `listParamsFields` order.
 */
export const listTestedParamsFields = (
  method: IMethodModel,
  isBodyWhole: boolean,
): IParameterModel[] => {
  const pathFields = listPathFields(method);
  return listParamsFields(method).filter(
    (parameter) =>
      !pathFields.includes(parameter) &&
      parameter.type.kind !== TypeReferenceKind.constant &&
      !(isBodyWhole && parameter.location === ParameterLocation.body),
  );
};

/**
 * The name of a v2 method's params argument.
 *
 * @remarks
 * - With no header field: `query` when it sends only query fields, `params` for body and query
 *   fields together (OG:conversations/item.go:45@a157b3db; M18 task 1420), else `body`, as in
 *   all 26 H methods with a params argument and no path field in it (H:volume.go:46, 54@8dd4897).
 * - With a header field beside body or query fields: `params` (A:betamessage.go:54,
 *   betafile.go:48, 122@80df704). A's query beside a header is only on paginated `List` methods, which take `params` too
 *   (A:betafile.go:48@80df704), so pagination leaves the name alone.
 * - With header fields alone: `query` on a GET (A:betafile.go:90, 106@80df704), `body` on a
 *   DELETE or POST (A:betafile.go:74, betamessagebatch.go:153@80df704); other verbs are refused.
 * - With a path field (`listPathFields`): `params` beside body fields (H:instancevolume.go:38@8dd4897)
 *   or header fields (A:betaskillversion.go:62, 112@80df704), and beside query or multipart fields
 *   (UNCONFIRMED, M18 task 1424, U-40 and U-41); `body` alone, on a DELETE (H:instancevolume.go:54@8dd4897) or a
 *   POST (UNCONFIRMED: the DELETE pin composed with the header-alone rule, which names a POST's
 *   argument `body`); `query` alone on a GET (UNCONFIRMED, M18 task 1424, U-42: the header-alone rule's
 *   GET name). Alone on a PUT or a PATCH no pin shows one, so it is refused (`ParamTypeService`).
 * - Beside a raw body (`findRawBody`), whose argument is `body`: `params`
 *   (H:volume.go:76@8dd4897; task 639).
 *
 * @param method - a written method with params fields.
 * @returns the argument name.
 */
export const toParamsArgumentName = (method: IMethodModel): string => {
  const hasEncodedFields = isParamsArgumentSent(method);
  const hasPathFields = listPathFields(method).length > 0;
  if (listHeaderFields(method).length > 0) {
    if (hasEncodedFields || hasPathFields) {
      return 'params';
    }
    return method.httpMethod === HttpMethod.get ? 'query' : 'body';
  }
  if (hasEncodedFields) {
    return hasPathFields ? 'params' : toEncodedArgumentName(method);
  }
  return method.httpMethod === HttpMethod.get ? 'query' : 'body';
};

/**
 * The params argument's name for body or query fields with no header or path field: `params`
 * beside a raw body (a positional body, `findRawBody`) or for body and query fields together
 * (`New(ctx, conversationID, params ItemNewParams, …)`, OG:conversations/item.go:45@a157b3db;
 * M18 task 1420), else `body` or `query`.
 *
 * @param method - a written method with body or query fields.
 * @returns the argument name.
 */
const toEncodedArgumentName = (method: IMethodModel): string => {
  const hasBodyFields = hasV2BodyFields(method);
  const hasQueryFields = listQueryFields(method).length > 0;
  if (hasRawBodyArgument(method) || (hasBodyFields && hasQueryFields)) {
    return 'params';
  }
  return hasBodyFields ? 'body' : 'query';
};

/**
 * Whether a written method takes a body argument of its own: a positional body that is no params
 * field, which the shape finder lets through only as a raw body (`findRawBody`).
 *
 * @param method - a written method.
 * @returns whether it has one.
 */
const hasRawBodyArgument = (method: IMethodModel): boolean =>
  method.parameters.some(
    (parameter) =>
      parameter.location === ParameterLocation.body && !isBodyFieldParameter(method, parameter),
  );

/**
 * A method's params argument name on its surface, or `null` when it has none (moved out of
 * `GoServiceRenderer` in M18 task 1335).
 *
 * @remarks
 * - On v1: `body` for JSON body fields, `query` for query fields, and beside a header field v2's
 *   rule (`toParamsArgumentName`: `params` as L:card.go:52@008aeaf, UNCONFIRMED for a header
 *   alone); `params` beside a raw body (CG:r2/bucketobject.go:169@08b721e2; M18 task 1335), and
 *   for body and query fields together, v2's name (M18 task 1420, UNCONFIRMED on v1, U-39).
 * - On v2 by its params fields (`toParamsArgumentName`, task 449).
 *
 * @param method - a written method.
 * @param surface - the SDK's surface.
 * @returns the argument name, or `null`.
 */
export const toSurfaceParamsArgumentName = (
  method: IMethodModel,
  surface: GoSurface,
): string | null => {
  if (!hasParamsStruct(method, surface)) {
    return null;
  }
  return surface === GoSurface.v2 ? toParamsArgumentName(method) : toV1ParamsArgumentName(method);
};

/**
 * A v1 method's params argument name (`toSurfaceParamsArgumentName`'s v1 rule).
 *
 * @param method - a written method with params fields.
 * @returns the argument name.
 */
const toV1ParamsArgumentName = (method: IMethodModel): string => {
  if (listHeaderFields(method).length > 0 || hasRawBodyArgument(method)) {
    return toParamsArgumentName(method);
  }
  const hasBodyFields = listBodyFields(method).length > 0 || hasComposedBody(method);
  if (hasBodyFields && listQueryFields(method).length > 0) {
    return 'params';
  }
  return hasBodyFields ? 'body' : 'query';
};

/**
 * Whether a method takes a params struct on a surface: it has a params field there, or its body
 * composes a declared model.
 *
 * @param method - a written method.
 * @param surface - the SDK's surface.
 * @returns whether it takes one.
 */
export const hasParamsStruct = (method: IMethodModel, surface: GoSurface): boolean => {
  const listFields = surface === GoSurface.v1 ? listV1ParamsFields : listParamsFields;
  return listFields(method).length > 0 || hasComposedBody(method);
};

/**
 * Whether a v2 method sends its params argument to `requestconfig`: not when it holds only header
 * or path fields, which the method sends itself, so `nil` goes in its place (A:betafile.go:85@80df704;
 * H:instancevolume.go:65@8dd4897; A:betaskillversion.go:76@80df704).
 *
 * @param method - a written method with params fields.
 * @returns whether the argument is sent.
 */
export const isParamsArgumentSent = (method: IMethodModel): boolean =>
  listEncodedFields(method).length > 0 || hasComposedBody(method);

/**
 * The properties a model's response struct declares: those Go does not exclude, less the
 * write-only ones, which the server never returns (F19).
 *
 * @remarks
 * A Go SDK declares a response struct and a params form apart, so each side drops what it never
 * carries; the SDK model keeps both markers on a declared model for that (D79). No pinned Go SDK
 * shows a spec with either marker, so the drop is UNCONFIRMED against Stainless's output.
 *
 * @param properties - a declared model's properties.
 * @returns the properties, in model order.
 */
export const listResponseProperties = (properties: readonly IPropertyModel[]): IPropertyModel[] =>
  properties.filter(
    ({ excludedTargets, isWriteOnly }) => !excludedTargets.includes(goTarget) && !isWriteOnly,
  );

/**
 * The properties a model's params form declares: those Go does not exclude, less the read-only
 * ones, which a request never sends (F19; UNCONFIRMED as `listResponseProperties` is).
 *
 * @param properties - a declared model's properties.
 * @returns the properties, in model order.
 */
export const listRequestProperties = (properties: readonly IPropertyModel[]): IPropertyModel[] =>
  properties.filter(
    ({ excludedTargets, isReadOnly }) => !excludedTargets.includes(goTarget) && !isReadOnly,
  );

/**
 * The declared models a type names: itself when a model, its items when a list, its variants when
 * a union. Inline objects and maps are refused elsewhere, so they name none.
 *
 * @param type - a property's or a model's type.
 * @returns the model names, in the order the type reaches them.
 */
export const listReferencedModelNames = (type: TypeReference): string[] => {
  if (type.kind === TypeReferenceKind.model) {
    return [type.name];
  }
  if (type.kind === TypeReferenceKind.array) {
    return listReferencedModelNames(type.items);
  }
  return type.kind === TypeReferenceKind.union
    ? type.variants.flatMap((variant) => listReferencedModelNames(variant.type))
    : [];
};

/**
 * Whether Go writes a declared model in package `shared`: it is declared directly under `$shared` and
 * not excluded from Go. The one rule that places a model (`SharedFileService`) and refers to it
 * (`GoTypeService.qualifyModelName`).
 *
 * @param definition - a declared model.
 * @returns whether it is a written `$shared` model.
 */
export const isSharedModel = ({
  resourcePath,
  excludedTargets,
}: Pick<IModelDefinition, 'resourcePath' | 'excludedTargets'>): boolean =>
  resourcePath.length === 1 &&
  resourcePath[0] === sharedResourceName &&
  !excludedTargets.includes(goTarget);

/**
 * Whether Go writes a declared model at all: a method reaches it, or a `force_generation: true` model
 * reaches it (itself included), the config reference saying the key generates a model even when no
 * endpoint uses it (config-reference-resources.md, `resources.*.models.*.force_generation`,
 * retrieved 2026-11-10). hypeman's config declares `BuildPolicy` and `PortMapping`, which no method
 * reaches, and H writes neither (H stainless.yml:90, 196@ebac695). One pin, so UNCONFIRMED (D113);
 * TypeScript writes such a model (hypeman-ts builds.ts:157@22f83f9).
 *
 * @param definition - a declared model.
 * @returns whether Go writes it.
 */
export const isWrittenModel = ({
  isReachedByMethod,
  isReachedByForcedModel,
}: Pick<IModelDefinition, 'isReachedByMethod' | 'isReachedByForcedModel'>): boolean =>
  isReachedByMethod || isReachedByForcedModel;

/**
 * The type of the parameter a method's refusal names alone, exactly `<location> parameter <wire
 * name>` as both surfaces describe one, so its owner follows its type; none for a refusal that
 * names a further cause (`, <reason>`, `beside a body`), which stays F23's (`GoUnwritableShapeFinder`;
 * moved here in task 636 B2, unchanged).
 *
 * @param method - a written method.
 * @param problem - one of its refusals' descriptions.
 * @returns the parameter's type, or none.
 */
export const listProblemParameterTypes = (method: IMethodModel, problem: string): TypeReference[] =>
  method.parameters
    .filter(({ location, wireName }) => problem === `${location} parameter ${wireName}`)
    .map(({ type }) => type);

/**
 * Whether a scheme fetches an OAuth2 client-credentials token, and so needs a token manager.
 *
 * @param scheme - a security scheme.
 * @returns whether the SDK sends a token request for it.
 */
export const isTokenScheme = ({ kind, tokenUrl }: ISecuritySchemeModel): boolean =>
  kind === SecuritySchemeKind.oauth2 && tokenUrl !== null;
