import {
  fieldRequestEncodings,
  readRequestBodyEncoding,
  toRequestEncoding,
  toResponseKind,
} from '../constants/media-type-encoding.constant.js';
import { configAttributeDefaults } from '../constants/method-config-defaults.constant.js';
import { readOperationText } from '../constants/operation-text.constant.js';
import { toRootNestedName } from '../constants/root-nested-name.constant.js';
import { isParamsField } from '../constants/parameter-presence.constant.js';
import { isSchemaMaybeString } from '../constants/schema-shape.constant.js';
import {
  findEmptyWholeBody,
  isWholeBodySpread,
} from '../constants/whole-body-placement.constant.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import { UnmodelledShapeKind } from '../enums/unmodelled-shape-kind.enum.js';
import type { IDeprecationModel } from '../interfaces/i-deprecation-model.js';
import type { IEndpoint } from '../interfaces/i-endpoint.js';
import type { IMethodBindingSource } from '../interfaces/i-method-binding-source.js';
import type { IMethodMappingParts } from '../interfaces/i-method-mapping-parts.js';
import type { IMethodEncodings } from '../interfaces/i-method-encodings.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IMethodStreamingModel } from '../interfaces/i-method-streaming-model.js';
import type { IMethodParameters } from '../interfaces/i-method-parameters.js';
import type { INestedNamingRoot } from '../interfaces/i-nested-naming-root.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { IRequestDefaultsModel } from '../interfaces/i-request-defaults-model.js';
import type { ISdkModelBuildContext } from '../interfaces/i-sdk-model-build-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { IUnmodelledShape } from '../interfaces/i-unmodelled-shape.js';

/**
 * Binds one SDK method to the spec endpoint it calls (F6): everything about a method that comes
 * from its endpoint, as the method's positional, envelope and body-name keys shape it.
 *
 * @remarks
 * Each method records the media types of its request body and success response, the pointer of its
 * operation, and every part of the endpoint the SDK model cannot describe, so a target writer's
 * unwritable-shape finder reports what it cannot write instead of dropping it (P1). Its params and
 * response types are named from the resource's type prefix (F7). The operation's snippets, examples,
 * request media types and naming overrides are carried for the features that act on them (F8, D31).
 * Its `default_request_options` become its request defaults (F12, M2a task 28).
 */
export class MethodBindingService {
  /**
   * @param methodParts - builds each method's parameters and response type, and names its params
   *   and response types.
   */
  constructor(private readonly methodParts: IMethodMappingParts) {}

  /**
   * Binds a method to its endpoint: builds its parameters, types and media types, names its params
   * and response types, and records what the SDK model cannot describe. The endpoint's dropped and
   * untyped parts are reported first, once per build (P12).
   *
   * @param source - its resource's type prefix (F7), its config key tokens and its declaration,
   *   whose positional, envelope and body-name keys the parameters and response read (F6).
   * @param endpoint - the endpoint it calls.
   * @param context - the build context, whose claimed type names its type names join.
   * @returns the method, with the attributes the config gives it at their neutral values: no alias,
   *   no excluded target, documented. The caller sets them from the method's config. Its
   *   deprecation is the operation's own (`deprecated` and `x-stainless-deprecation-message`); the
   *   method's `deprecated` config wins over it. It is not paginated: which methods page is
   *   decided once the declared models exist (F13). Its request encoding and response kind are
   *   read from its media types and its `streaming` block (F15), and how it streams (F14). Its
   *   request defaults are its own `default_request_options` (F12), which an alias carries from it.
   *   `null`, after `Method/InvalidBinaryUpload` or `Streaming/UnsupportedParamsStructure`, when its
   *   upload or its streaming params cannot be built: the method is left out.
   */
  bindMethod(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IMethodModel | null {
    const { methodParameterService, methodTypeNamingService, responseEnvelopeService } =
      this.methodParts;
    this.methodParts.endpointShapeReportService.reportSpecShapes(endpoint, context);
    const encodings = this.readEncodings(source, endpoint);
    if (!this.checkBodies(source, endpoint, encodings.requestEncoding, context)) {
      return null;
    }
    const methodParameters = methodParameterService.buildParameters(source, endpoint, context);
    const envelope = responseEnvelopeService.buildResponseType(source, endpoint, context);
    const { responseType, isResponseSchemaComponent, ...unwrapping } = envelope;
    const paramsRoot = this.claimParamsRoot(source, endpoint, methodParameters, context);
    const responseTypeName = this.nameResponseType(responseType, source, context);
    const parameters = this.nameParameters(source, methodParameters, paramsRoot, context);
    const streaming = this.buildStreaming(source, endpoint, paramsRoot.name, context);
    return {
      name: source.methodTokens.at(-1) ?? '',
      specPointer: endpoint.specPointer,
      configKeyPath: null,
      aliasOf: null,
      httpMethod: endpoint.httpMethod,
      path: endpoint.path,
      parameters,
      paramsTypeName: paramsRoot.name,
      paramsComposedModels: methodParameters.composedModels,
      bodyModelName: methodParameters.bodyModelName,
      isBodyClosed: methodParameters.isBodyClosed,
      paramsObjectConstraints: methodParameters.objectConstraints,
      bodyParameterName: methodParameters.bodyParameterName,
      isBodySpread: isWholeBodySpread(parameters, methodParameters.bodyParameterName, streaming),
      requestMediaType: endpoint.requestBody?.mediaType ?? null,
      ...encodings,
      responseType: methodTypeNamingService.nameNestedResponse(
        responseType,
        { name: responseTypeName, isComponentRoot: isResponseSchemaComponent },
        source,
        context,
      ),
      ...unwrapping,
      responseTypeName,
      responseMediaType: endpoint.successResponse?.mediaType ?? null,
      errorResponses: this.methodParts.errorResponseService.buildErrorResponses(endpoint, context),
      streaming,
      unconfiguredEventStream: this.buildEventStream(source, endpoint, context),
      unmodelledShapes: this.listUnmodelledShapes(endpoint, methodParameters, context),
      deprecation: this.readDeprecation(endpoint, context),
      ...readOperationText(endpoint.operation),
      pagination: null,
      requestDefaults: this.buildRequestDefaults(source, context),
      ...configAttributeDefaults,
      ...this.methodParts.carriedExtensionService.readOperationExtensions(endpoint, context),
    };
  }

  /**
   * Models a stream the method has no block for (`StreamingModelService.buildUnconfiguredEventStream`),
   * then claims its event type's name when the event is a plain `string`: the inferred response
   * name, `<Resource><Method>Response`, as H declares `InstanceLogsResponse = string` for the
   * events of `instances.logs` and lists it in `api.md` (hypeman-ts
   * `src/resources/instances/instances.ts:132,790`, `api.md:48@22f83f9d`). An event that is a
   * declared model keeps its name, as H streams `BuildEvent` (`src/resources/builds.ts:54`).
   *
   * @param source - the method.
   * @param endpoint - its endpoint, whose success response holds the event schema.
   * @param context - the build context, whose claimed type names the event's name joins.
   * @returns the stream, or `null` when the method has none of this kind.
   */
  private buildEventStream(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IMethodStreamingModel | null {
    const { streamingModelService, methodTypeNamingService: naming } = this.methodParts;
    const stream = streamingModelService.buildUnconfiguredEventStream(source, endpoint, context);
    if (stream === null || stream.eventType.kind === TypeReferenceKind.model) {
      return stream;
    }
    return { ...stream, eventTypeName: naming.claimResponseTypeName(source, context) };
  }

  /** Reads the operation's deprecation (`SchemaExtensionService.readDeprecation`). */
  private readDeprecation(
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IDeprecationModel | null {
    const { operation, specPointer } = endpoint;
    return this.methodParts.schemaExtensionService.readDeprecation(operation, specPointer, context);
  }

  /**
   * Models how a bound method streams (`StreamingModelService`, F14), then claims its names: the
   * event type's when it is neither a declared model nor `unknown`, with its nested objects named
   * under it as a response type's are, and a dual-mode method's split params names.
   *
   * @param source - the method, with its `streaming` block.
   * @param endpoint - its endpoint.
   * @param paramsTypeName - its params type name, already claimed.
   * @param context - the build context, whose claimed type names these names join.
   * @returns the streaming model, or `null` when the method does not stream.
   */
  private buildStreaming(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    paramsTypeName: string | null,
    context: ISdkModelBuildContext,
  ): IMethodStreamingModel | null {
    const { streamingModelService, methodTypeNamingService } = this.methodParts;
    const streaming = streamingModelService.buildMethodStreaming(
      source,
      endpoint,
      paramsTypeName,
      context,
    );
    if (streaming === null) {
      return null;
    }
    const { eventType, paramDiscriminator, paramsBaseName } = streaming;
    const isEventNamed =
      eventType.kind !== TypeReferenceKind.model &&
      !(
        eventType.kind === TypeReferenceKind.primitive &&
        eventType.primitive === PrimitiveKind.unknown
      );
    const eventTypeName = isEventNamed
      ? methodTypeNamingService.claimStreamEventTypeName(source, context)
      : null;
    const eventRoot = { name: eventTypeName, isComponentRoot: false };
    return {
      ...streaming,
      paramsBaseName:
        paramDiscriminator === null || paramsBaseName === null
          ? paramsBaseName
          : methodTypeNamingService.claimSplitParamsBaseName(
              paramsBaseName,
              paramsTypeName,
              source,
              context,
            ),
      eventType:
        methodTypeNamingService.nameNestedResponse(eventType, eventRoot, source, context) ??
        eventType,
      eventTypeName,
    };
  }

  /**
   * Reads how the method's request body travels and what its success response is, from their media
   * types and its `streaming` block (F14, F15); whether the request body is required, and whether the
   * success response's schema may be a string (`IMethodModel.isResponseSchemaMaybeString`, task 138).
   */
  private readEncodings(source: IMethodBindingSource, endpoint: IEndpoint): IMethodEncodings {
    return {
      ...readRequestBodyEncoding(endpoint.requestBody),
      responseKind: toResponseKind(
        endpoint.successResponse?.mediaType ?? null,
        source.declaration.streaming !== undefined,
      ),
      isRequestBodyRequired: endpoint.requestBody?.isRequired === true,
      isResponseSchemaMaybeString: isSchemaMaybeString(endpoint.successResponse?.schema ?? null),
    };
  }

  /**
   * Raises the F15 findings about an endpoint's bodies, and tells whether its upload can be built
   * (`MediaTypeChoiceService`) and, for a streaming method, whether its params can be split
   * (`StreamingModelService`, F14). A method that cannot is left out, and its endpoint recorded in
   * `leftOutEndpointKeys`, so it is not also reported as not configured.
   *
   * @returns `false` when the method is left out.
   */
  private checkBodies(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    requestEncoding: RequestEncoding | null,
    context: ISdkModelBuildContext,
  ): boolean {
    const { mediaTypeChoiceService } = this.methodParts;
    mediaTypeChoiceService.reportBodyShapes(
      endpoint,
      requestEncoding === RequestEncoding.binary,
      context,
    );
    if (
      mediaTypeChoiceService.checkUpload(endpoint, context) &&
      this.methodParts.streamingModelService.checkParams(source, endpoint, context)
    ) {
      return true;
    }
    context.leftOutEndpointKeys.add(endpoint.key);
    return false;
  }

  /**
   * Reads a method's `default_request_options` (F12 contract 2, M2a task 28): its `timeout`, through
   * `DurationService.resolveDurationMs`, which reports a refused value, and its `max_retries` as
   * written.
   *
   * @param source - the method's config key tokens and declaration.
   * @param context - the config positions and the collector.
   * @returns the request defaults, or `null` when the method sets no value that applies.
   */
  private buildRequestDefaults(
    source: IMethodBindingSource,
    context: ISdkModelBuildContext,
  ): IRequestDefaultsModel | null {
    const options = source.declaration.default_request_options;
    const timeoutMs = this.methodParts.durationService.resolveDurationMs(
      [...source.methodTokens, 'default_request_options', 'timeout'],
      options?.timeout,
      context,
    );
    const maxRetries = options?.max_retries ?? null;
    return timeoutMs === null && maxRetries === null ? null : { timeoutMs, maxRetries };
  }

  /**
   * Reports an `x-stainless-param` name on the request body's schema when no params type takes it:
   * the body is sent whole and nothing else is a params field (P1).
   */
  private reportUnusedParamsName(endpoint: IEndpoint, context: ISdkModelBuildContext): void {
    const pointer = this.methodParts.methodTypeNamingService.locateParamsExtension(
      endpoint,
      context,
    );
    if (pointer !== null) {
      this.methodParts.endpointShapeReportService.reportUnusedParamsName(pointer, context);
    }
  }

  /**
   * Claims the params type name of a method with a params object, or with an empty whole body,
   * which the name names; for any other method, reports a params name nothing takes.
   *
   * @returns the name, or `null` when the method has neither, and whether the request body is a
   *   component schema, which its nested names start under (`INestedTypeNameModel.isComponentRoot`).
   */
  private claimParamsRoot(
    source: IMethodBindingSource,
    endpoint: IEndpoint,
    methodParameters: IMethodParameters,
    context: ISdkModelBuildContext,
  ): INestedNamingRoot {
    const { methodTypeNamingService } = this.methodParts;
    const isComponentRoot = methodTypeNamingService.isRequestBodyComponent(endpoint);
    const isNamed =
      this.hasParamsObject(methodParameters) ||
      findEmptyWholeBody(methodParameters.parameters) !== undefined;
    if (!isNamed) {
      this.reportUnusedParamsName(endpoint, context);
      return { name: null, isComponentRoot };
    }
    const name = methodTypeNamingService.claimParamsTypeName(source, endpoint, context);
    return { name, isComponentRoot };
  }

  /** Whether a method has a params object: a params field, or a composed model its body inherits. */
  private hasParamsObject({ parameters, composedModels }: IMethodParameters): boolean {
    return composedModels.length > 0 || parameters.some(isParamsField);
  }

  /**
   * Names the inline objects of the params fields, and an empty whole body: with no params object,
   * the params type name names its empty interface, as Task 39 names an empty object
   * (`<Name> {}`, erratum 39-R1, ruling T40-b; the method form is UNCONFIRMED, D38). Beside a params
   * object it stays unnamed, and is written inline.
   */
  private nameParameters(
    source: IMethodBindingSource,
    methodParameters: IMethodParameters,
    paramsRoot: INestedNamingRoot,
    context: ISdkModelBuildContext,
  ): IParameterModel[] {
    const named = this.methodParts.methodTypeNamingService.nameNestedParams(
      methodParameters.parameters,
      paramsRoot,
      source,
      context,
    );
    const emptyBody = findEmptyWholeBody(named);
    if (paramsRoot.name === null || this.hasParamsObject(methodParameters)) {
      return named;
    }
    const nestedName = toRootNestedName(paramsRoot.name);
    return named.map((parameter) =>
      parameter === emptyBody && parameter.type.kind === TypeReferenceKind.object
        ? { ...parameter, type: { ...parameter.type, nestedName } }
        : parameter,
    );
  }

  /**
   * Names a response type that is not a model, which is named already; `null` for no response.
   */
  private nameResponseType(
    responseType: TypeReference | null,
    source: IMethodBindingSource,
    context: ISdkModelBuildContext,
  ): string | null {
    if (responseType === null || responseType.kind === TypeReferenceKind.model) {
      return null;
    }
    return this.methodParts.methodTypeNamingService.claimResponseTypeName(source, context);
  }

  /**
   * Lists the parts of an endpoint the SDK model cannot describe yet.
   *
   * @param endpoint - the endpoint.
   * @param methodParameters - the parameters built for it, with the declared models its object body
   *   composes.
   * @param context - the spec and the declared models, which a multipart body may reach.
   * @returns a JSON, multipart or form-urlencoded body that yields no body parameter (properties or
   *   composed models beside `additionalProperties`, ruling R34): a writer must refuse it rather
   *   than drop it. A body with no schema is one parameter typed `unknown` (ruling M2-Q46), and a
   *   body sent whole is one parameter, so neither is listed. Every local `$ref` is followed, so
   *   none is listed (ruling S6, F1). Then a multipart body that reaches a declared model holding a
   *   file, at the use (`fileInDeclaredModel`, F15).
   */
  private listUnmodelledShapes(
    endpoint: IEndpoint,
    { parameters, composedModels }: IMethodParameters,
    context: ISdkModelBuildContext,
  ): IUnmodelledShape[] {
    const { requestBody } = endpoint;
    const hasBodyFields =
      composedModels.length > 0 ||
      parameters.some((parameter) => parameter.location === ParameterLocation.body);
    const encoding = toRequestEncoding(requestBody?.mediaType ?? null);
    const isFieldBody = encoding !== null && fieldRequestEncodings.includes(encoding);
    return [
      ...(requestBody !== null && isFieldBody && !hasBodyFields
        ? [
            {
              kind: UnmodelledShapeKind.jsonBodyWithoutFields,
              specPointer: requestBody.specPointer,
            },
          ]
        : []),
      ...this.listDeclaredModelFiles(endpoint, context),
    ];
  }

  /**
   * Lists the use of a declared model holding a file in a multipart body (`fileInDeclaredModel`,
   * F15), which the model would type as a string.
   */
  private listDeclaredModelFiles(
    endpoint: IEndpoint,
    context: ISdkModelBuildContext,
  ): IUnmodelledShape[] {
    const specPointer = this.methodParts.mediaTypeChoiceService.findDeclaredModelFile(
      endpoint,
      context,
    );
    return specPointer === null
      ? []
      : [{ kind: UnmodelledShapeKind.fileInDeclaredModel, specPointer }];
  }
}
