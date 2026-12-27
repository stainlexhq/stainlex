import {
  type IHeaderEntryModel,
  type IMethodModel,
  resolveNamedJsonAccept,
  resolveNamedJsonMediaType,
} from '@stainlex/sdk-model';

import { renderHeaderMerge } from '../constants/header-parameters.constant.js';
import { renderParamsTransforms } from '../constants/params-transform.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { renderMethodDocstring } from '../constants/python-method-docstring.constant.js';
import { findWholeBodyArgument } from '../constants/whole-body.constant.js';
import { orderStreamArguments } from '../constants/stream-arguments.constant.js';
import {
  idempotencyKeyLines,
  requestOptionArguments,
  tailImports,
  tailLines,
} from '../constants/request-options.constant.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonArgument } from '../interfaces/i-python-argument.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonWholeBody } from '../interfaces/i-python-whole-body.js';
import type { IResourceMethodContext } from '../interfaces/i-resource-method-context.js';
import type { IResourceMethodParts } from '../interfaces/i-resource-method-parts.js';
import type { IResourcePageParts } from '../interfaces/i-resource-page-parts.js';
import type { IResourceStreamParts } from '../interfaces/i-resource-stream-parts.js';
import type { IStreamOverload } from '../interfaces/i-stream-overload.js';
import type { ResourceMethodPartsService } from './resource-method-parts.service.js';
import type { UploadBodyService } from './upload-body.service.js';

/**
 * Writes one method of a resource class, sync or async, as a class member.
 *
 * @remarks
 * The shapes are the observed ones (`wiki/03-stainless-reference/python-output-observed-v1-2.md`,
 * topics 6 and 7; the arguments and the call are `ResourceMethodPartsService`'s):
 * - `def name(self, <path args>, *, <keyword args>, <tail>) -> Model:`, an optional keyword argument
 *   written `T | Omit = omit` (`O resources/arrival_and_departure.py:48-63@b90fe1f`); the async
 *   twin is `async def` and awaits the call (`O resources/agency.py:97,122@b90fe1f`);
 * - each string path argument guarded by `if not x: raise ValueError(...)` before any request, the message
 *   kept verbatim, as callers and the generated tests match it (ON-27;
 *   `O resources/agency.py:66-67@b90fe1f`, `A resources/models.py:76@40155da`,
 *   `O tests/api_resources/test_agency.py:52-56@b90fe1f`);
 * - the call `self._<verb>(path, [body=<transform>,] options=make_request_options(..., [query=<transform>]),
 *   cast_to=Model)`, the transform `maybe_transform({...}, x_params.XParams)`, or
 *   `await async_maybe_transform(...)` in the async twin (`O resources/arrival_and_departure.py:78-97,203-210@b90fe1f`,
 *   `I resources/embeddings.py:101-117,196@12b6674`); a method that sends both has both transforms,
 *   over its one params type (`H resources/workspaces/sessions/messages.py:229-243@9be4f05`), which
 *   for a call that is not paginated is that form composed with the plain ones above (UNCONFIRMED:
 *   H's are paginated);
 * - a method a param switches to streaming: three `@overload` signatures, `Literal[False] | Omit`
 *   in place returning the model, `Literal[True]` and then `bool` after the required arguments
 *   returning `Stream[Event]` and the union, then the `@required_args` implementation, which picks the
 *   params type by the discriminator and passes `stream=` and `stream_cls=`
 *   (`A resources/completions.py:48-58,154-166,260-272,366-410@40155da`; async `AsyncStream`, `:440-779`);
 * - a JSON Lines method: the plain method returning `JSONLDecoder[Event]` (`AsyncJSONLDecoder` in the
 *   async twin), cast to it, with `stream=True` (`A resources/messages/batches.py:278-327,581-630@40155da`),
 *   its wrappers as A's beta twin lists them (`A resources/beta/messages/batches.py:826,850,874,898@40155da`);
 * - a paginated method: `return self._get_api_list(path, page=..., [body=...,] options=..., model=Item[,
 *   method="post"])`, its async twin unawaited (`ResourcePagePartsService`, task 434).
 *
 * Each method's docstring follows its signature (`renderMethodDocstring`, task 432-M): on the plain
 * method, and on each streaming overload before its `...`, the `@required_args` implementation having
 * none (`A resources/completions.py:69-152,367-386@40155da`). An overload of a method with no
 * docstring has `...` alone as its body, which the formatter puts on the signature's last line.
 */
export class ResourceMethodService {
  /**
   * @param resourceMethodPartsService - reads and checks the method.
   * @param uploadBodyService - writes the body that is not JSON and the binary or text response.
   */
  constructor(
    private readonly resourceMethodPartsService: ResourceMethodPartsService,
    private readonly uploadBodyService: UploadBodyService,
  ) {}

  /**
   * Writes one method.
   *
   * @param method - the method, not excluded from Python.
   * @param context - the written models, and whether the method is the async twin's.
   * @returns its lines, indented as a class member, and its imports.
   * @throws UnwritableSdkModelException for a shape the writer does not write yet.
   */
  renderMethod(method: IMethodModel, context: IResourceMethodContext): IPythonCodeBlock {
    const parts = this.resourceMethodPartsService.readMethodParts(method, context);
    const defaults = this.renderRequestDefaults(method, context.resourceHeaders, parts);
    return parts.stream === null
      ? this.renderPlainMethod(
          parts,
          defaults,
          findWholeBodyArgument(method, parts.keywordArguments),
        )
      : this.renderStreamingMethod(parts, parts.stream, defaults);
  }

  /**
   * What the method does before its call about its request defaults (task 435):
   * - its `default_request_options.timeout`, in seconds, taken while neither the call nor the client
   *   sets one (`A resources/completions.py:387-388@40155da`). The client's own timeout therefore
   *   beats the method's, against F12 contract 2, as the pinned shape does; a fractional second is
   *   written as a decimal (UNCONFIRMED);
   * - each header argument's merge (`renderHeaderMerge`, task 478), after the timeout
   *   (`A resources/completions.py:387-392@40155da`);
   * - its resource's `default_request_options.headers`, merged under every header the method or
   *   the caller sets, so theirs win (`P resources/beta/assistants.py:158,213@5e36cd3`, openai-python
   *   v2.53.0), after the header merge (`A resources/beta/files.py:216-226@40155da`). Several
   *   headers in one line are UNCONFIRMED;
   * - the `Content-Type` of a JSON body whose media type is not `application/json`, which the runtime
   *   would send (`resolveNamedJsonMediaType`), in the same line, and before it the `Accept` of a
   *   response of another JSON type or JSON Lines (`resolveNamedJsonAccept`; both UNCONFIRMED: no
   *   pinned SDK has one).
   *
   * They come after the path guards and an `Accept` line, and before an upload's body
   * (`UploadBodyService.renderPrelude`; `A resources/beta/files.py:215-226,312-325@40155da`). For
   * the timeout beside an upload or an `Accept` line that placement is UNCONFIRMED, no pinned method
   * having both.
   */
  private renderRequestDefaults(
    method: IMethodModel,
    resourceHeaders: readonly IHeaderEntryModel[],
    { headerArguments }: IResourceMethodParts,
  ): IPythonCodeBlock {
    const timeoutMs = method.requestDefaults?.timeoutMs ?? null;
    const accept = resolveNamedJsonAccept(method);
    const mediaType = resolveNamedJsonMediaType(method);
    const headers = [
      ...resourceHeaders,
      ...(accept === null ? [] : [{ name: 'Accept', value: accept }]),
      ...(mediaType === null ? [] : [{ name: 'Content-Type', value: mediaType }]),
    ].map(({ name, value }) => `${JSON.stringify(name)}: ${JSON.stringify(value)}`);
    const merges = headerArguments.map((argument) => renderHeaderMerge(argument));
    return {
      lines: [
        ...(timeoutMs === null
          ? []
          : [
              '        if not is_given(timeout) and self._client.timeout == DEFAULT_TIMEOUT:',
              `            timeout = ${timeoutMs / 1000}`,
            ]),
        ...merges.flatMap(({ lines }) => lines),
        ...(headers.length === 0
          ? []
          : [`        extra_headers = {${headers.join(', ')}, **(extra_headers or {})}`]),
      ],
      imports: [
        ...(timeoutMs === null ? [] : [pythonImports.isGiven, pythonImports.defaultTimeout]),
        ...merges.flatMap(({ imports }) => imports),
      ],
    };
  }

  /**
   * A method no param switches to streaming: its signature, guards, request defaults and call, which
   * passes `stream=True` for a JSON Lines method (`A resources/messages/batches.py:326@40155da`) and
   * sends a body sent whole as itself (`wholeBody`, task 1324). A streaming method has none: its
   * discriminator is a body field beside it.
   */
  private renderPlainMethod(
    parts: IResourceMethodParts,
    defaults: IPythonCodeBlock,
    wholeBody: IPythonWholeBody | null,
  ): IPythonCodeBlock {
    const transforms = renderParamsTransforms(parts, null, this.isAwaited(parts), wholeBody);
    const call = this.toCall(parts, transforms, parts.isJsonLinesStream ? ['stream=True'] : []);
    return {
      lines: [
        ...this.renderSignature(
          parts,
          [],
          this.renderKeywordArguments(parts.keywordArguments),
          parts.response.text,
        ),
        ...renderMethodDocstring(parts, parts.keywordArguments),
        ...this.renderGuards(parts),
        ...this.uploadBodyService.renderPrelude(parts, defaults.lines),
        `        return ${call}`,
      ],
      imports: [
        ...this.listCommonImports(parts),
        ...transforms.flatMap(({ imports }) => imports),
        ...this.uploadBodyService.listImports(parts),
        ...defaults.imports,
      ],
    };
  }

  /**
   * Lists the overloads of a streaming method.
   *
   * @param responseText - the non-streaming return type text.
   * @param streamText - the stream return type text.
   * @param unionText - the return type text when `stream` is a plain bool.
   * @returns the overloads: the default, the streamed one and the one where `stream` is a plain bool.
   */
  private listStreamOverloads(
    responseText: string,
    streamText: string,
    unionText: string,
  ): readonly IStreamOverload[] {
    return [
      {
        annotation: 'Literal[False] | Omit = omit',
        isAfterRequired: false,
        returnText: responseText,
      },
      { annotation: 'Literal[True]', isAfterRequired: true, returnText: streamText },
      { annotation: 'bool', isAfterRequired: true, returnText: unionText },
    ];
  }

  /** A method a param switches to streaming: the three overloads, then the implementation. */
  private renderStreamingMethod(
    parts: IResourceMethodParts,
    stream: IResourceStreamParts,
    defaults: IPythonCodeBlock,
  ): IPythonCodeBlock {
    const streamClass = parts.isAsync ? 'AsyncStream' : 'Stream';
    const streamText = `${streamClass}[${stream.event.text}]`;
    const unionText = `${parts.response.text} | ${streamText}`;
    const overloads = this.listStreamOverloads(parts.response.text, streamText, unionText);
    const transforms = renderParamsTransforms(parts, stream, this.isAwaited(parts), null);
    const call = this.toCall(parts, transforms, [
      `stream=${stream.discriminator} or False`,
      `stream_cls=${streamText}`,
    ]);
    const required = parts.keywordArguments
      .filter(({ isRequired }) => isRequired)
      .map(({ name }) => JSON.stringify(name));
    const requiredLists = `[${required.join(', ')}], [${[...required, JSON.stringify(stream.discriminator)].join(', ')}]`;
    return {
      lines: [
        ...overloads.flatMap(({ annotation, isAfterRequired, returnText }) => [
          ...this.renderSignature(
            parts,
            ['    @overload'],
            this.renderStreamArguments(parts, stream, annotation, isAfterRequired),
            returnText,
          ),
          ...renderMethodDocstring(
            parts,
            orderStreamArguments(parts.keywordArguments, stream, isAfterRequired),
          ),
          '        ...',
          '',
        ]),
        ...this.renderSignature(
          parts,
          [`    @required_args(${requiredLists})`],
          this.renderStreamArguments(
            parts,
            stream,
            'Literal[False] | Literal[True] | Omit = omit',
            false,
          ),
          unionText,
        ),
        ...defaults.lines,
        `        return ${call}`,
      ],
      imports: [
        ...this.listCommonImports(parts),
        ...transforms.flatMap(({ imports }) => imports),
        ...defaults.imports,
        pythonImports.overload,
        pythonImports.literal,
        pythonImports.requiredArgs,
        parts.isAsync ? pythonImports.asyncStream : pythonImports.stream,
        ...stream.event.imports,
      ],
    };
  }

  /** The imports every method needs: the tail's, the response's, the path's and the call's. */
  private listCommonImports(parts: IResourceMethodParts): IPythonImport[] {
    const hasOptional = [...parts.keywordArguments, ...parts.headerArguments].some(
      ({ isRequired }) => !isRequired,
    );
    return [
      ...tailImports,
      ...parts.response.imports,
      ...parts.castTo.imports,
      ...parts.path.imports,
      ...parts.keywordArguments.flatMap(({ annotation }) => annotation.imports),
      ...parts.headerArguments.flatMap(({ annotation }) => annotation.imports),
      ...(parts.upload?.positionalArgument?.annotation.imports ?? []),
      ...(hasOptional ? [pythonImports.omitType, pythonImports.omit] : []),
      pythonImports.makeRequestOptions,
    ];
  }

  /**
   * The signature: the decorators, `def` (or `async def`), `self`, the path arguments, a bare `*`,
   * the keyword arguments, the tail and the return annotation, one argument per line.
   */
  private renderSignature(
    parts: IResourceMethodParts,
    decorators: readonly string[],
    keywordLines: readonly string[],
    returnText: string,
  ): string[] {
    return [
      ...decorators,
      `    ${this.isAwaited(parts) ? 'async ' : ''}def ${parts.name}(`,
      '        self,',
      ...parts.pathTemplateArguments
        .filter(({ name }) => parts.pathArgumentNames.includes(name))
        .map(({ name, annotation }) => `        ${name}: ${annotation},`),
      ...this.renderBodyArgument(parts.upload?.positionalArgument ?? null),
      '        *,',
      ...keywordLines,
      ...this.renderKeywordArguments(parts.headerArguments),
      ...tailLines,
      ...(parts.hasIdempotencyKey ? idempotencyKeyLines : []),
      `    ) -> ${returnText}:`,
    ];
  }

  /** A raw body's positional argument, after the path arguments. */
  private renderBodyArgument(argument: IPythonArgument | null): string[] {
    return argument === null ? [] : [`        ${argument.name}: ${argument.annotation.text},`];
  }

  /** The keyword arguments: `name: T` when required, `name: T | Omit = omit` when not. */
  private renderKeywordArguments(keywordArguments: readonly IPythonArgument[]): string[] {
    return keywordArguments.map(({ name, annotation, isRequired }) =>
      isRequired
        ? `        ${name}: ${annotation.text},`
        : `        ${name}: ${annotation.text} | Omit = omit,`,
    );
  }

  /**
   * The keyword arguments of one streaming signature: the discriminator in its own place, or after
   * the required arguments (`A resources/completions.py:57,161,267@40155da`).
   */
  private renderStreamArguments(
    parts: IResourceMethodParts,
    stream: IResourceStreamParts,
    annotation: string,
    isAfterRequired: boolean,
  ): string[] {
    return orderStreamArguments(parts.keywordArguments, stream, isAfterRequired).flatMap(
      (argument) =>
        argument.name === stream.discriminator
          ? [`        ${stream.discriminator}: ${annotation},`]
          : this.renderKeywordArguments([argument]),
    );
  }

  /**
   * The guard of each string path parameter, in path order, raising before any request is sent: an
   * `int` is no empty value at `0` (task 1320; gcore-python writes none for `app_id: int`,
   * `P src/gcore/resources/fastedge/apps/apps.py:375-401@a64efa11`).
   */
  private renderGuards(parts: IResourceMethodParts): string[] {
    return parts.pathTemplateArguments
      .filter(({ annotation }) => annotation === 'str')
      .flatMap(({ name }) => [
        `        if not ${name}:`,
        `            raise ValueError(f"Expected a non-empty value for \`${name}\` but received {${name}!r}")`,
      ]);
  }

  /** The call: `self._<verb>(...)`, awaited in the async twin, on one line for the formatter to wrap. */
  private toCall(
    parts: IResourceMethodParts,
    [body, query]: readonly [IPythonAnnotation, IPythonAnnotation],
    streamArguments: readonly string[],
  ): string {
    const options = this.toOptions(parts, query.text === '' ? null : query.text);
    const { page } = parts;
    const callArguments = [
      parts.path.text,
      ...(page === null ? [] : [`page=${page.page.text}`]),
      ...(body.text === '' ? [] : [`body=${body.text}`]),
      ...this.uploadBodyService.listCallArguments(parts),
      `options=${options}`,
      ...(page === null ? [`cast_to=${parts.castTo.text}`] : this.listPageArguments(parts, page)),
      ...streamArguments,
    ];
    return `${this.toCallee(parts)}(${callArguments.join(', ')})`;
  }

  /**
   * What the call calls: `self.<verb>`, or `self._get_api_list` for a paginated method, awaited in the
   * async twin unless it is paginated.
   */
  private toCallee(parts: IResourceMethodParts): string {
    const verb = parts.page === null ? parts.verb : '_get_api_list';
    return `${this.isAwaited(parts) ? 'await ' : ''}self.${verb}`;
  }

  /**
   * The call's `make_request_options(...)`: the request options, the idempotency key, the query and
   * the method's security, each when it has one.
   *
   * @param query - the transformed query, or `null` when the arguments do not travel in the query.
   */
  private toOptions(parts: IResourceMethodParts, query: string | null): string {
    const securityArgument =
      parts.securityArgument === null ? '' : `, security=${parts.securityArgument}`;
    const idempotencyArgument = parts.hasIdempotencyKey ? ', idempotency_key=idempotency_key' : '';
    const queryArgument = query === null ? '' : `, query=${query}`;
    return `make_request_options(${requestOptionArguments}${idempotencyArgument}${queryArgument}${securityArgument})`;
  }

  /**
   * The arguments a paginated call ends with: the item model, then the HTTP method when it is not a
   * GET (`H resources/workspaces/peers/peers.py:171-172@9be4f05`).
   */
  private listPageArguments(parts: IResourceMethodParts, page: IResourcePageParts): string[] {
    const method = parts.verb === '_get' ? [] : [`method=${JSON.stringify(parts.verb.slice(1))}`];
    return [`model=${page.item.text}`, ...method];
  }

  /**
   * Whether the method is an `async def` that awaits its call: the async twin's, unless it is
   * paginated, whose async twin returns its `AsyncPaginator` unawaited
   * (`A resources/models.py:220-283@40155da`).
   */
  private isAwaited(parts: IResourceMethodParts): boolean {
    return parts.isAsync && parts.page === null;
  }
}
