import {
  type IMethodModel,
  type IMethodStreamingModel,
  type ISdkModel,
  type IStreamingHandlerModel,
  ParameterLocation,
  PrimitiveKind,
  ResponseKind,
  type TypeReference,
  StreamFormat,
  StreamingAction,
  StreamingMatch,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type IUnwritableShape,
  type IUnwritableShapeRow,
  listReachedHandlers,
  toRowShape,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import {
  goJsonLinesRuntimePath,
  goStreamAcceptMediaTypes,
  goStreamingMethodSuffix,
  goStreamPackageNames,
} from '../constants/go-streaming.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { goClientRefusalRows } from '../constants/go-client-refusal-rows.constant.js';
import {
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoMethodResult } from '../interfaces/i-go-method-result.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/** Why v1 streaming is refused: task 440 found no v1 SSE or JSON Lines in K, O or L. */
const v1Refusal = 'streaming on v1, which no pinned v1 Go SDK shows (task 440)';

/**
 * Writes the streaming methods of the v2 surface (F14, M5b task 456) and refuses the streams it does
 * not write. Three shapes are written, each from a bannered pin:
 * - a server-sent event stream a param switches on: the method as written without the switch, and a
 *   `<Method>Streaming` twin that sets it with `option.WithJSONSet(<switch>, true)` after the merge
 *   and returns `*ssestream.Stream[<Event>]` (A:message.go:55-91@80df704);
 * - a server-sent event stream no param switches on: only `<Method>Streaming`, which prepends
 *   `Accept: text/event-stream` (H:build.go:83-97@8dd4897);
 * - a JSON Lines stream no param switches on: only `<Method>Streaming`, which prepends
 *   `Accept: application/x-jsonl` and returns `*jsonl.Stream[<Event>]` built from the raw response
 *   (A:messagebatch.go:158-171@80df704; A:betamessagebatch.go:176-193@80df704).
 * An argument error returns `NewStream[<Event>](nil, err)` (H:build.go:92@8dd4897). The event is a
 * declared object model, or a plain `string`, `ssestream.Stream[string]` (H:instance.go:129@8dd4897;
 * task 639).
 *
 * @remarks
 * Refused (`Unsupported/NotYetWritten`): every stream on v1, owned by phase 3, since task 440 found
 * none in K, O or L; and on v2, as no pin shows them (UNCONFIRMED): a stream skipped for Go, a
 * paged stream, events that are neither a declared object model nor a plain string, a JSON Lines
 * stream a param switches on, a switch that is no boolean body field, and a JSON Lines response
 * with no `streaming` block beside `on_event` rules that change how a line is read, since the one
 * `jsonl.go` applies the SDK-wide rules to every line while MB-1 reads such a response plain (the
 * Python writer refuses the same).
 */
export class GoStreamingMethodService {
  /**
   * @param goNamingService - names the streaming method.
   * @param goTypeService - qualifies the event type's name.
   * @param responseTypeService - says whether the event type is a declared object model.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly goTypeService: GoTypeService,
    private readonly responseTypeService: ResponseTypeService,
  ) {}

  /**
   * Lists the shapes of a method's stream the writer refuses.
   *
   * @param resource - the method's resource.
   * @param method - a written method.
   * @param context - the SDK model and its surface.
   * @returns one shape per reason; none for a method that does not stream, or a written stream.
   */
  listShapes(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IUnwritableShape[] {
    const { streaming } = method;
    if (streaming === null) {
      return [];
    }
    const memberPath = `${resource.resourcePath.join('.')}.${method.name}`;
    const toShape = (row: IUnwritableShapeRow, reason: string): IUnwritableShape =>
      toRowShape(row, {
        description: `method ${memberPath}: ${reason}`,
        specPointer: method.specPointer,
        configKeyPath: null,
        subject: memberPath,
      });
    if (context.namingContext.surface === GoSurface.v1) {
      return [toShape(goClientRefusalRows.v1Streaming, v1Refusal)];
    }
    return this.listRefusals(method, streaming, context).map((reason) =>
      toShape(goClientRefusalRows.streamingForm, reason),
    );
  }

  /**
   * Names a method's streaming method, `<Method>Streaming`.
   *
   * @param method - a streaming method.
   * @param namingContext - the SDK model's casing and the surface.
   * @returns the Go name, for example `NewStreaming`.
   */
  toMethodName(method: IMethodModel, namingContext: IGoNamingContext): string {
    return `${this.goNamingService.toMethodName(method.name, namingContext)}${goStreamingMethodSuffix}`;
  }

  /**
   * Names a written stream's event type: its declared object model, qualified in package `shared`, or
   * `string` for a plain string event (H:instance.go:129@8dd4897).
   *
   * @param method - a streaming method the shape finder let through.
   * @param context - the SDK model and its naming.
   * @returns the Go type, for example `MessageEvent`.
   * @throws UnwritableSdkModelException for a method that does not stream, or events of another
   *   type (a missed shape).
   */
  toEventTypeName(method: IMethodModel, context: IGoTypeContext): string {
    const eventTypeName = this.findEventTypeName(method.streaming?.eventType ?? null, context);
    if (eventTypeName === null) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its stream');
    }
    return eventTypeName;
  }

  /** An event type's Go type: a declared object model's name, `string`, or `null` for any other. */
  private findEventTypeName(
    eventType: TypeReference | null,
    context: IGoTypeContext,
  ): string | null {
    if (
      eventType?.kind === TypeReferenceKind.model &&
      this.isObjectModel(eventType.name, context)
    ) {
      return this.goTypeService.qualifyModelName(eventType.name, eventType.name, context);
    }
    return eventType !== null && this.isPlainString(eventType) ? 'string' : null;
  }

  /** Whether a type is a string with no format, not nullable. */
  private isPlainString(type: TypeReference): boolean {
    return (
      type.kind === TypeReferenceKind.primitive &&
      type.primitive === PrimitiveKind.string &&
      type.format === null &&
      !type.isNullable
    );
  }

  /**
   * How a streaming method reads its result (see the class remarks).
   *
   * @param method - a streaming method the shape finder let through.
   * @param context - the SDK model and its naming.
   * @returns the result.
   * @throws UnwritableSdkModelException as `toEventTypeName` does.
   */
  toResult(method: IMethodModel, context: IGoTypeContext): IGoMethodResult {
    const streaming = this.requireStreaming(method);
    const packageName = goStreamPackageNames[streaming.format];
    const eventTypeName = this.toEventTypeName(method, context);
    const constructor = `${packageName}.NewStream[${eventTypeName}]`;
    const reader = streaming.format === StreamFormat.sse ? 'ssestream.NewDecoder(raw)' : 'raw';
    return {
      methodNameSuffix: goStreamingMethodSuffix,
      declarationLines: ['\tvar (', '\t\traw *http.Response', '\t\terr error', '\t)'],
      signature: `(stream *${packageName}.Stream[${eventTypeName}])`,
      errorReturn: `return ${constructor}(nil, err)`,
      destination: '&raw',
      finalReturn: `\treturn ${constructor}(${reader}, err)`,
      preludeLines: [this.toSwitchLine(streaming, method)],
      isPaged: false,
    };
  }

  /**
   * The runtime packages a resource's streaming methods use.
   *
   * @param methods - the resource's written methods.
   * @param modulePath - the SDK's module path.
   * @returns the import paths, in format order, each once.
   */
  listImports(methods: readonly IMethodModel[], modulePath: string): string[] {
    const formats = new Set(
      methods.flatMap(({ streaming }) => (streaming === null ? [] : [streaming.format])),
    );
    return Object.values(StreamFormat)
      .filter((format) => formats.has(format))
      .map((format) => `${modulePath}/packages/${goStreamPackageNames[format]}`);
  }

  /**
   * Lists the optional runtime files the SDK's streams need: `packages/jsonl/jsonl.go` when a written
   * method streams JSON Lines, as A ships it beside such methods and H, with none, does not
   * (A:packages/jsonl/jsonl.go@80df704). `ssestream` is in every v2 SDK, as in H's.
   *
   * @param model - the SDK model.
   * @returns the paths, by their path in the SDK.
   */
  listOptionalFilePaths(model: ISdkModel): string[] {
    const hasJsonLines = listWrittenResources(model.resources).some(({ methods }) =>
      listWrittenMethods(methods).some(({ streaming }) => streaming?.format === StreamFormat.jsonl),
    );
    return hasJsonLines ? [goJsonLinesRuntimePath] : [];
  }

  /**
   * The line that makes the request stream, after the options merge: the switch set to `true`
   * (A:message.go:87@80df704), or the stream's `Accept` header prepended (H:build.go:89@8dd4897): for
   * JSON Lines, the spec's own media type, since a strict server refuses another with 406.
   */
  private toSwitchLine(
    { format, paramDiscriminator }: IMethodStreamingModel,
    { responseKind, responseMediaType }: IMethodModel,
  ): string {
    const acceptType =
      responseKind === ResponseKind.jsonl && responseMediaType !== null
        ? responseMediaType
        : goStreamAcceptMediaTypes[format];
    return paramDiscriminator === null
      ? `\topts = append([]option.RequestOption{option.WithHeader("Accept", ${toGoStringLiteral(acceptType)})}, opts...)`
      : `\topts = append(opts, option.WithJSONSet(${toGoStringLiteral(paramDiscriminator)}, true))`;
  }

  /** The v2 refusals of one stream (see the class remarks), in that order. */
  private listRefusals(
    method: IMethodModel,
    streaming: IMethodStreamingModel,
    context: IGoTypeContext,
  ): string[] {
    const { eventType, format, paramDiscriminator } = streaming;
    const isWrittenEvent = this.findEventTypeName(eventType, context) !== null;
    const reasons = [
      {
        isRefused: streaming.excludedTargets.includes(goTarget),
        reason: 'streaming skipped for Go',
      },
      {
        isRefused: method.pagination !== null,
        reason: 'a paged stream, which no pinned Go SDK shows',
      },
      {
        isRefused: !isWrittenEvent,
        reason: 'stream events that are neither a declared object model nor a plain string',
      },
      {
        isRefused: format === StreamFormat.jsonl && paramDiscriminator !== null,
        reason: 'a JSON Lines stream a param switches on, which no pinned Go SDK shows',
      },
      {
        isRefused:
          paramDiscriminator !== null && !this.isBooleanBodyField(method, paramDiscriminator),
        reason: `param_discriminator ${paramDiscriminator ?? ''} is no boolean body field`,
      },
      {
        isRefused:
          format === StreamFormat.jsonl &&
          !streaming.isConfigured &&
          !this.isPlainLineRead(context.model.streamingHandlers),
        reason:
          'a JSON Lines response with no streaming block beside on_event rules that change how its lines are read',
      },
    ];
    return reasons.filter(({ isRefused }) => isRefused).map(({ reason }) => reason);
  }

  /** Whether the switch names a boolean body parameter, which `option.WithJSONSet` can set. */
  private isBooleanBodyField(method: IMethodModel, discriminator: string): boolean {
    return method.parameters.some(
      ({ location, wireName, type }) =>
        location === ParameterLocation.body &&
        wireName === discriminator &&
        type.kind === TypeReferenceKind.primitive &&
        type.primitive === PrimitiveKind.boolean,
    );
  }

  /**
   * Whether the SDK's `on_event` rules read a JSON Lines line as MB-1's plain read does: the one
   * rule a line reaches is a fallthrough `yield` with no `error_property`.
   */
  private isPlainLineRead(handlers: readonly IStreamingHandlerModel[]): boolean {
    const reached = listReachedHandlers(handlers, false);
    const [first] = reached;
    return (
      reached.length === 1 &&
      first?.match === StreamingMatch.fallthrough &&
      first.action === StreamingAction.yield &&
      first.errorProperty === null
    );
  }

  /** Whether a model name is a declared object model v2 writes. */
  private isObjectModel(name: string, context: IGoTypeContext): boolean {
    const definition = this.responseTypeService.findModel(name, context);
    return (
      definition !== undefined &&
      this.responseTypeService.toModelKind(definition, context) === GoModelKind.object
    );
  }

  /** A method's streaming model, which the caller has checked. */
  private requireStreaming(method: IMethodModel): IMethodStreamingModel {
    if (method.streaming === null) {
      throw new UnwritableSdkModelException(goTarget, `method ${method.name}`, 'its stream');
    }
    return method.streaming;
  }
}
