import {
  type IMethodModel,
  type IMethodStreamingModel,
  type IParameterModel,
  type IPrimitiveTypeReference,
  type IStreamingHandlerModel,
  isParamsField,
  PrimitiveKind,
  StreamingAction,
  StreamFormat,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { listReachedHandlers } from '@stainlex/writer-kit';

import { typescriptTarget } from './typescript-target.constant.js';

/**
 * Finds how the TypeScript SDK streams one method (F14).
 *
 * @param method - a method the SDK writes.
 * @returns its streaming model; else its `text/event-stream` response with no `streaming` block
 *   (`IMethodModel.unconfiguredEventStream`), which always streams, as hypeman-ts writes
 *   `APIPromise<Stream<InstanceLogsResponse>>` with `stream: true` for `instances.logs`, whose
 *   config has no block (`src/resources/instances/instances.ts:128-139@22f83f9d`; H5, against
 *   MB-2); `null` when it does not stream or its `skip` leaves TypeScript out, in which case an
 *   event-stream or JSON Lines response is read as an unread binary `Response` (MB-2; UNCONFIRMED
 *   for `skip`).
 */
export const findWrittenStreaming = ({
  streaming,
  unconfiguredEventStream,
}: IMethodModel): IMethodStreamingModel | null => {
  if (streaming === null) {
    return unconfiguredEventStream;
  }
  return streaming.excludedTargets.includes(typescriptTarget) ? null : streaming;
};

/**
 * Whether TypeScript writes a method as the stream of a `text/event-stream` response that has no
 * `streaming` block (`IMethodModel.unconfiguredEventStream`, H5).
 *
 * @param method - a method the SDK writes.
 * @returns `true` for such a method.
 */
export const isUnconfiguredEventStream = (method: IMethodModel): boolean =>
  method.streaming === null && method.unconfiguredEventStream !== null;

/**
 * Whether a method's success response is read through `JSONLDecoder` (MB-1): a JSON Lines response
 * with no `streaming` block, written in the reference SDK's form with no handlers.
 *
 * @param streaming - the method's written streaming model.
 * @returns `true` for an unconfigured JSON Lines stream.
 */
export const isDecodedAsJsonLines = (streaming: IMethodStreamingModel): boolean =>
  !streaming.isConfigured && streaming.format === StreamFormat.jsonl;

/**
 * Whether some methods return a `Stream` (every written streaming method but an MB-1 one), or a
 * `JSONLDecoder` (an MB-1 one), so their file imports it.
 *
 * @param methods - the written methods of one file.
 * @param isDecoder - `true` to ask about `JSONLDecoder`, `false` about `Stream`.
 * @returns whether one of them does.
 */
export const isStreamReturned = (methods: readonly IMethodModel[], isDecoder: boolean): boolean =>
  methods.some((method) => {
    const streaming = findWrittenStreaming(method);
    return streaming !== null && isDecodedAsJsonLines(streaming) === isDecoder;
  });

/**
 * Finds the params field a dual-mode method's `param_discriminator` names, by its wire name (F14).
 *
 * @param method - the method.
 * @param discriminator - the `param_discriminator`, for example `stream`.
 * @returns the field, whose SDK name keys it in the params types; `undefined` when no params field
 *   has that wire name, which `MethodShapeService` refuses.
 */
export const findDiscriminatorField = (
  method: IMethodModel,
  discriminator: string,
): IParameterModel | undefined =>
  method.parameters.find(
    (parameter) => isParamsField(parameter) && parameter.wireName === discriminator,
  );

/**
 * Resolves the base name of a dual-mode streaming method's split params types (F14), which its
 * params argument is typed as the union of.
 *
 * @param method - the method.
 * @returns `IMethodStreamingModel.paramsBaseName` when TypeScript streams the method in dual mode
 *   and its discriminator is a params field; `null` for any other method, whose params type is its
 *   own.
 */
export const resolveSplitParamsBase = (method: IMethodModel): string | null => {
  const streaming = findWrittenStreaming(method);
  const discriminator = streaming?.paramDiscriminator ?? null;
  return discriminator === null || findDiscriminatorField(method, discriminator) === undefined
    ? null
    : (streaming?.paramsBaseName ?? null);
};

/**
 * Whether a configured JSON Lines stream can yield anything: one of the handlers its line loop
 * reaches yields. The SDK-wide `Streaming/NoYieldHandler` checks the whole list, which an
 * event-type handler can satisfy although a line has no event name.
 *
 * @param handlers - every handler, in declared order.
 * @returns `true` when a reachable line handler yields.
 */
export const isLineYielded = (handlers: readonly IStreamingHandlerModel[]): boolean =>
  listReachedHandlers(handlers, false).some(({ action }) => action === StreamingAction.yield);

/**
 * Finds the discriminator field of a method TypeScript writes as a dual-mode stream (F14).
 *
 * @param method - the method.
 * @returns the params field its `param_discriminator` names; `undefined` for any other method.
 */
export const findWrittenDiscriminator = (method: IMethodModel): IParameterModel | undefined => {
  const discriminator = findWrittenStreaming(method)?.paramDiscriminator ?? null;
  return discriminator === null ? undefined : findDiscriminatorField(method, discriminator);
};

/** The type of a dual-mode method's discriminator in `<Base>Base` (F14, AN-M2b 10). */
export const discriminatorType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.boolean,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};
