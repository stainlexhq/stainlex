import type { HttpMethod } from '../enums/http-method.enum.js';
import type { RequestEncoding } from '../enums/request-encoding.enum.js';
import type { ResponseKind } from '../enums/response-kind.enum.js';
import type { ICodeSnippetModel } from './i-code-snippet-model.js';
import type { IDeprecationModel } from './i-deprecation-model.js';
import type { IErrorResponseModel } from './i-error-response-model.js';
import type { IMcpExposureModel } from './i-mcp-exposure-model.js';
import type { IMediaTypeModel } from './i-media-type-model.js';
import type { IMethodCliModel } from './i-method-cli-model.js';
import type { IMethodExampleModel } from './i-method-example-model.js';
import type { IMethodPaginationModel } from './i-method-pagination-model.js';
import type { IMethodStreamingModel } from './i-method-streaming-model.js';
import type { IModelTypeReference } from './i-model-type-reference.js';
import type { IObjectConstraintsModel } from './i-object-constraints-model.js';
import type { IParameterModel } from './i-parameter-model.js';
import type { IRequestDefaultsModel } from './i-request-defaults-model.js';
import type { ISecurityRequirementModel } from './i-security-requirement-model.js';
import type { TypeReference } from './i-type-reference.js';
import type { IUnmodelledShape } from './i-unmodelled-shape.js';

/**
 * One SDK method, bound to exactly one spec endpoint (F6).
 *
 * @remarks
 * An alias method (`type: alias`) is bound to the endpoint of the method it points to, and carries
 * that method's parameters, types and type names unchanged, so a writer declares those types once.
 */
export interface IMethodModel {
  /** The snake_case name from the config, for example `retrieve`. A target writer cases it. */
  name: string;
  /**
   * The JSON pointer of the operation it is bound to, which locates findings about it, for example
   * `/paths/~1accounts/post`. An alias carries its target's.
   */
  specPointer: string;
  /**
   * The config key path the method is declared at, for example
   * `resources.accounts.subresources.cards.methods.list` or `resources.$client.methods.health`; an
   * alias carries its own. `null` for a method an operation declares with `x-stainless-method`,
   * which has no config key. Read by the SDK-model diff to name the key responsible for a change.
   */
  configKeyPath: string | null;
  /**
   * The snake_case name of the method of the same resource this one is an alias of, from `to`, or
   * `null` for a method that is not an alias.
   */
  aliasOf: string | null;
  /** The endpoint's HTTP method. */
  httpMethod: HttpMethod;
  /** The endpoint's path template, for example `/accounts/{account_id}`. */
  path: string;
  /**
   * Every parameter: the positional ones first, in argument order; then the others in spec order,
   * the path, query, header and cookie parameters (path-item level first; an operation-level one
   * replaces a path-item one of the same name and location), then the request body's properties.
   */
  parameters: readonly IParameterModel[];
  /**
   * The params type's name, for example `AccountCreateParams`. It is set exactly when a params object
   * exists (a parameter that is not positional, or a model the body composes), or when the body sent
   * whole is an empty object, whose type it names (`<Name> {}`, ruling T40-b, UNCONFIRMED). It is
   * `null` otherwise.
   */
  paramsTypeName: string | null;
  /**
   * The declared models an object request body composes through `allOf`, in `allOf` order; empty
   * for any other body. The params type inherits their fields, and the whole params object is sent
   * as the body, so the fields of these models travel with {@link parameters} (F7).
   */
  paramsComposedModels: readonly IModelTypeReference[];
  /**
   * The declared model the request body is a `$ref` to, directly, when the body is an object whose
   * fields {@link parameters} copy; `null` for any other body.
   *
   * @remarks
   * Recorded, not acted on: the fields stay parameters and the model gains no request use
   * (`ModelWireUseService`), so no writer's output changes for it. The Go writer holds such a body
   * whole, as H's `InstanceStandbyParams.StandbyInstanceRequest` (H:instance.go:1781-1788@8dd4897;
   * task 639).
   */
  bodyModelName: string | null;
  /**
   * Whether `additionalProperties: false` closes the object request body whose fields are
   * {@link parameters}, on its schema or on an `allOf` entry merged into it (`IObjectTypeReference.isClosed`).
   * `false` for a body whose schema does not say, and for any other body, whose type says.
   */
  isBodyClosed: boolean;
  /**
   * What the object request body whose fields are {@link parameters} says of its properties as a
   * whole (`minProperties`, `not`, …), for the values a generated test sends; `null` for any other
   * body, or one that says nothing (T4).
   */
  paramsObjectConstraints: IObjectConstraintsModel | null;
  /**
   * The name of the one positional parameter that holds a request body sent whole, from
   * `body_param_name`, else `body`: a body that is not an object, a map, or an object with a part no
   * object can merge. `null` when the body is sent as one parameter per property, or there is none.
   */
  bodyParameterName: string | null;
  /**
   * Whether the body sent whole from the params object spreads into its variants' fields
   * (`isWholeBodySpread`, CF-M2c 2): an `anyOf` of plain objects beside path or header fields
   * only. The params object is then one of the variants, so the README example passes a variant's
   * fields (`listSpreadBodyFieldNames`), not the body field. `false` for every other method.
   */
  isBodySpread: boolean;
  /**
   * The media type the request body is sent as, or `null` when the endpoint takes no body.
   *
   * @remarks
   * Among the media types every generated target may use under `x-stainless-only` (MB-5):
   * `application/json` whenever offered, otherwise the first JSON media type, otherwise the first
   * of any, in code-unit order. When no media type serves every generated target, the same rule
   * runs over all of them, and a writer the choice leaves out refuses the method
   * (`excludedMediaType`). Recorded even when the SDK model cannot describe the body, so a target
   * writer that cannot send it refuses the method instead of writing it without its body (P1).
   */
  requestMediaType: string | null;
  /**
   * How the request body travels, read from {@link requestMediaType}; `null` when the endpoint takes
   * no body (F15). A `multipart` or `formUrlEncoded` body's fields are {@link parameters}, as a JSON
   * object body's are; a `binary` body is one positional parameter of `PrimitiveKind.file`, and a
   * `text` body one `string` parameter (MB-3).
   */
  requestEncoding: RequestEncoding | null;
  /**
   * The wire names of the multipart parts whose `encoding.<part>.contentType` is JSON, in spec
   * order: each is sent as one JSON part rather than as bracketed text parts (CF-PY
   * `workers/scripts/scripts.py` `update`, `multipart_syntax="json"`, R5 section 2c). Empty for any
   * other body. A target writer that cannot send such a part must refuse the method (P1).
   */
  jsonEncodedParts: readonly string[];
  /**
   * The JSON type the method resolves to, or `null` when the success response has no JSON body, and
   * for a `DELETE` whose JSON success response has no schema (erratum 40-R2).
   * When the response is unwrapped, this is the type of {@link responseEnvelopeProperty}, not of the
   * envelope.
   */
  responseType: TypeReference | null;
  /**
   * The JSON pointer of the whole success response's schema, when the method returns one property of it
   * ({@link responseEnvelopeProperty}); `null` when {@link responseType} is the response as the server
   * sends it. No SDK writes its type: the documentation of the HTTP API shows it (F45, M20 task 1572), from
   * `ISdkModel.documentedSchemas` (R76).
   */
  responseEnvelopePointer: string | null;
  /**
   * The property of the success response's envelope the method returns in place of the envelope
   * (`unwrap_response`, `settings.unwrap_response_fields`), or `null` when it returns the response
   * as it is.
   */
  responseEnvelopeProperty: string | null;
  /**
   * Whether the envelope lists {@link responseEnvelopeProperty} under `required`, so the unwrapped
   * value is always present; `false` when the response is not unwrapped. A target writer types an
   * optional unwrapped value as possibly absent.
   */
  isResponseEnvelopePropertyRequired: boolean;
  /**
   * The response type's inferred name, `<Resource><Method>Response`, for example
   * `AccountListResponse`. Set exactly when {@link responseType} is set and is not a model, which is
   * named already (F7, inferred names).
   */
  responseTypeName: string | null;
  /**
   * The media type of the success response's body, or `null` when it has none (a `204`).
   *
   * @remarks
   * Chosen as {@link requestMediaType} is. A response that is not JSON has a `null`
   * `responseType`, so this is what tells a writer that a body exists which it would otherwise
   * type `void`.
   */
  responseMediaType: string | null;
  /**
   * What the success response body is, read from {@link responseMediaType} and the method's
   * `streaming` block: `none` when it has no body (F14, F15; MB-2, MB-4).
   */
  responseKind: ResponseKind;
  /**
   * Whether the request body is `required: true` in the spec; `false` when the method has none
   * (M2c task 138: a target's tests read it to tell a required body sent empty).
   */
  isRequestBodyRequired: boolean;
  /**
   * Whether the success response's schema under {@link responseMediaType} may be a string: it states
   * `type: string` (alone or among others), or is a `$ref` or a composition, which this flag does not
   * follow and so reads as may-be. `false` when the response has no body schema, or an inline schema
   * of another type or of none (M2c task 138: a mock serves such a body only as JSON, XML or text).
   */
  isResponseSchemaMaybeString: boolean;
  /**
   * How the method streams, from its `streaming` block, or from a JSON Lines success response
   * without one (MB-1); `null` when it does not stream (F14).
   */
  streaming: IMethodStreamingModel | null;
  /**
   * A `text/event-stream` success response with no `streaming` block, modelled as the stream it is
   * (`isConfigured` false, `sse`, no param switch), when its event is a declared model or a plain
   * `string`; `null` otherwise.
   *
   * @remarks
   * Recorded beside the binary response MB-2 writes ({@link responseKind} stays `binary` and
   * {@link streaming} `null`), so a writer streams it only by reading this field. The Go writer streams it, as H
   * writes `InstanceService.LogsStreaming` and `BuildService.EventsStreaming` for such responses
   * (H:instance.go:129, build.go:83@8dd4897; hypeman's config gives neither a `streaming` block, and
   * hypeman-ts streams both too). Task 639. The TypeScript writer streams it too, as hypeman-ts
   * writes `APIPromise<Stream<InstanceLogsResponse>>` and `APIPromise<Stream<BuildEvent>>`
   * (`src/resources/instances/instances.ts:132`, `src/resources/builds.ts:54@22f83f9d`; H5). A plain
   * `string` event takes the inferred response name as its `eventTypeName`
   * (`InstanceLogsResponse = string`, `instances.ts:790`).
   */
  unconfiguredEventStream: IMethodStreamingModel | null;
  /**
   * Every part of the endpoint the SDK model cannot describe yet, in spec order: parameters, then
   * the request body, then the success response. Empty when the model describes the whole endpoint.
   *
   * @remarks
   * Such a part is left out of {@link parameters}, {@link responseType} and the media types, so a
   * target writer must refuse a method whose list is not empty rather than write it without that part.
   */
  unmodelledShapes: readonly IUnmodelledShape[];
  /**
   * The targets that do not generate this method, in the config reference's language order, `node`
   * read as `typescript`: from its own `skip` and `only` (`skip` wins when both are set) and its
   * resource's `excludedTargets`.
   */
  excludedTargets: readonly string[];
  /** Its deprecation, from `deprecated`, or `null` when it is not deprecated. */
  deprecation: IDeprecationModel | null;
  /**
   * Its operation's `summary`, or `null` when it has none. The config's own method `summary` is not
   * honoured (`MethodConfigReadService`), so it never replaces this.
   */
  summary: string | null;
  /**
   * Its operation's `description`, or `null` when it has none. The config's own method `description`
   * is not honoured (`MethodConfigReadService`), so it never replaces this.
   */
  description: string | null;
  /** `false` for `document: false`: the method is left out of snippet documentation (F34). */
  isDocumented: boolean;
  /**
   * The hand-written snippets of its operation's `x-stainless-snippets`, in the order the spec
   * writes them (F36; D31: carried only).
   */
  snippets: readonly ICodeSnippetModel[];
  /** The custom examples of its operation's `x-stainless-examples`, in spec order (F45; D31). */
  examples: readonly IMethodExampleModel[];
  /**
   * Every media type the request body may be sent as, in spec order, each with the targets its
   * `x-stainless-only` excludes; empty when there is no body. {@link requestMediaType} is one of them.
   */
  requestMediaTypes: readonly IMediaTypeModel[];
  /**
   * Every media type the success response may be sent as, in spec order, each with the targets its
   * `x-stainless-only` excludes; empty when the success response has no body (F8).
   * {@link responseMediaType} is one of them.
   */
  responseMediaTypes: readonly IMediaTypeModel[];
  /**
   * Every status key of the operation's `responses`, in spec order: codes such as `200` or `101`,
   * ranges such as `4XX`, and `default`. Empty when it declares none. A target's tests read it to
   * tell an operation no mock answers with success (only errors, or a `101` upgrade; T16).
   */
  responseStatuses: readonly string[];
  /**
   * The error responses the operation declares, in spec order: its `4xx` and `5xx` statuses and, beside a success,
   * `default`; empty when it declares none. For the documentation only (F45, M20 task 1573): an SDK raises its own
   * error class for the status.
   */
  errorResponses: readonly IErrorResponseModel[];
  /**
   * What the operation answers with beside its success and its errors, in spec order: every further `2xx`, every `3xx`,
   * and `default` when no other status is a success, so it may be the success, an error or both. For the documentation
   * only (F45): an SDK writes the first success alone.
   */
  otherResponses: readonly IErrorResponseModel[];
  /**
   * The alternatives of the operation's effective security, each the schemes (with their scopes) it
   * requires together (an AND set): the operation's own `security`, else the config's root
   * `security`, else the document's. An empty
   * alternative is `{}`, no authentication. Empty when no security applies. A scheme name the spec's
   * `components.securitySchemes` does not define stays in its alternative, which no option can
   * satisfy, and raises `Security/SchemeNotFound` (F11).
   */
  securityAlternatives: ReadonlyArray<readonly ISecurityRequirementModel[]>;
  /**
   * The page the method returns, or `null` when it is not paginated (F13). An alias carries its
   * target's. A paginated method resolves to a page of {@link IMethodPaginationModel.itemType}
   * rather than to {@link responseType}, which still describes one page's body.
   */
  pagination: IMethodPaginationModel | null;
  /**
   * The method's own timeout and retry count, from its `default_request_options`, or `null` when it
   * sets neither (F12 contract 2, M2a task 28). An alias carries its target's.
   */
  requestDefaults: IRequestDefaultsModel | null;
  /**
   * Why the method's generated tests are skipped, from its own `skip_test_reason`: the string form,
   * or the per-language map's `typescript` entry, else its `node` entry (F35). `null` when it sets
   * none, or a map naming neither. An alias reads its own, not its target's.
   *
   * @remarks
   * Resolved for TypeScript, the one target that writes tests in phase 1; a second target needs a
   * per-target shape like `IDeprecationModel`. Which of `typescript` and `node` wins when a map
   * names both, and whether a map takes a `default`, are UNCONFIRMED: no source gives either, so a
   * `default` key is not read.
   */
  skipTestReason: string | null;
  /**
   * Why the method's generated Python tests are skipped, from its own `skip_test_reason`: the string
   * form, or the per-language map's `python` entry (F35, M5a task 421). `null` when it sets neither.
   * The `python` key follows the target's name; no source shows a Python map entry (UNCONFIRMED).
   */
  pythonSkipTestReason: string | null;
  /**
   * Why the method's generated Go tests are skipped, from its own `skip_test_reason`: the string form, or
   * the per-language map's `go` entry (F35). `null` when it sets neither. The `go` key follows the target's
   * name; no source shows a Go map entry (UNCONFIRMED).
   */
  goSkipTestReason: string | null;
  /**
   * Why the test of the method's CLI command is skipped, from its own `skip_test_reason`: the string form, or
   * the per-language map's `cli` entry (F30, F35). `null` when it sets neither. The `cli` key follows the
   * target's name; no source shows one (UNCONFIRMED).
   */
  cliSkipTestReason: string | null;
  /**
   * The response property the method's snippets refer to, from `docs.response_property`: the name,
   * `false` to log the whole response, or `null` when unset (F34). A name that is not on the
   * response is reported as `ReadmeExample/UnknownResponseProperty` and left as written here.
   *
   * @remarks
   * Its only effect today is the fallback for a README example slot with no `response_property`
   * of its own. Which snippets Stainless applies it to (README usage, code samples, `api.md`) is
   * UNCONFIRMED.
   */
  docsResponseProperty: string | false | null;
  /** How the method appears as a CLI command, from its `cli` block (F30, M8 task 707). */
  cli: IMethodCliModel;
  /**
   * Whether the method becomes an MCP tool, its tags and its per-tool overrides, from its own `mcp`
   * over its resource's (F31, D171, M8 task 708; carried until M9 honours the keys).
   */
  mcp: IMcpExposureModel;
}
