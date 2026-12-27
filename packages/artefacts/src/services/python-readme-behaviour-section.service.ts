import { hasPaginatedMethod } from '@stainlex/sdk-model';
import {
  type ILanguageProfile,
  type MethodCallRenderService,
  ReadmeSectionKind,
} from '@stainlex/writer-kit';

import { defaultItemName } from '../constants/readme-example-names.constant.js';
import {
  millisecondsPerMinute,
  millisecondsPerSecond,
  pythonIndent,
} from '../constants/python-readme.constant.js';
import { defaultReadmeUploadPath } from '../constants/readme-file-upload.constant.js';
import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { IReadmeSlotCall } from '../interfaces/i-readme-slot-call.js';
import type { PythonReadmeSnippetService } from './python-readme-snippet.service.js';

/**
 * Writes the Python README's sections about calling methods: nested params, pagination, file
 * uploads, errors, retries and timeouts (F34).
 *
 * @remarks
 * The error, retry and timeout texts are O's (`O README.md:108-195@b90fe1f`) with the SDK's names
 * and defaults substituted. Nested params follow I (`I README.md:139-159@12b6674`; L words it
 * differently, `L README.md:189-209@a345491`). Pagination follows L and H, which write it alike
 * (`L README.md:126-165@a345491`, `H README.md:118-187@9be4f05`), and file uploads follow H
 * word for word (`H README.md:189-207@9be4f05`). Pagination shows only the two loops, because the
 * page accessors L and H show beyond them read scheme fields (`.data`, `.starting_after`). A section with a call is written without one when the SDK has no such example,
 * because inventing a call would mean inventing its arguments. The error section does not show
 * `errors.example_properties`, because O's example shows no error body.
 */
export class PythonReadmeBehaviourSectionService implements IReadmeSectionSource {
  /**
   * @param pythonReadmeSnippetService - builds the client constructions and the calls.
   * @param methodCallRenderService - renders the file a `file_uploads` example sends.
   * @param languageProfile - writes the heads of the loops.
   */
  constructor(
    private readonly pythonReadmeSnippetService: PythonReadmeSnippetService,
    private readonly methodCallRenderService: MethodCallRenderService,
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.pagination]: (context) => this.buildPagination(context),
      [ReadmeSectionKind.nestedParams]: (context) => this.buildNestedParams(context),
      [ReadmeSectionKind.fileUploads]: (context) => this.buildFileUploads(context),
      [ReadmeSectionKind.errors]: (context) => this.buildErrors(context),
      [ReadmeSectionKind.retries]: (context) => this.buildRetries(context),
      [ReadmeSectionKind.timeouts]: (context) => this.buildTimeouts(context),
    };
  }

  /**
   * Writes the pagination section: auto-pagination in the sync and the async client.
   *
   * @param context - the section context.
   * @returns the section, or `null` when no method of the SDK is paginated. Only the `pagination`
   *   slot's own example is shown, and only when its method is paginated.
   */
  buildPagination(context: IReadmeSectionContext): string | null {
    const { model } = context;
    if (!hasPaginatedMethod(model.client.methods, model.resources)) {
      return null;
    }
    const lines = [
      '## Pagination',
      `List methods in the ${model.client.className} API are paginated.`,
      'This library provides auto-paginating iterators with each list response, so you do not have to request successive pages manually:',
    ];
    const slotCall = this.pythonReadmeSnippetService.findOwnCall(context, 'pagination');
    if (slotCall !== null && slotCall.call.method.pagination !== null) {
      lines.push(
        this.buildPageLoopExample(context, slotCall, false),
        'Or, asynchronously:',
        this.buildPageLoopExample(context, slotCall, true),
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes the nested-params section from the `nested_params` slot's call.
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `nested_params` slot.
   */
  buildNestedParams(context: IReadmeSectionContext): string | null {
    const snippet = this.pythonReadmeSnippetService;
    const slotCall = snippet.findOwnCall(context, 'nested_params');
    if (slotCall === null) {
      return null;
    }
    const { model, packageName } = context;
    return [
      '## Nested params',
      'Nested parameters are dictionaries, typed using `TypedDict`, for example:',
      snippet.fence([
        `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
        '',
        snippet.renderClientWithOptions(model, []),
        '',
        ...snippet.renderResultLines(slotCall, false),
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the file-uploads section from the `file_uploads` slot's call: the file read from the
   * slot's `file_path` as a `Path`.
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `file_uploads` slot, or its
   *   `file_param` names no file parameter (which the SDK model reports).
   */
  buildFileUploads(context: IReadmeSectionContext): string | null {
    const snippet = this.pythonReadmeSnippetService;
    const slotCall = snippet.findOwnCall(context, 'file_uploads');
    const fileParam = slotCall?.example.fileParam ?? null;
    if (slotCall === null || fileParam === null) {
      return null;
    }
    const { model, packageName } = context;
    const path = this.methodCallRenderService.toLiteral(
      slotCall.example.filePath ?? defaultReadmeUploadPath,
    );
    const call = this.methodCallRenderService.build(
      model,
      slotCall.example,
      slotCall.example.params,
      {
        [fileParam]: `Path(${path})`,
      },
    );
    return [
      '## File uploads',
      'Request parameters that correspond to file uploads can be passed as `bytes`, or a [`PathLike`](https://docs.python.org/3/library/os.html#os.PathLike) instance or a tuple of `(filename, contents, media type)`.',
      snippet.fence([
        'from pathlib import Path',
        `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
        '',
        snippet.renderClientWithOptions(model, []),
        '',
        snippet.renderCallVia(model, { example: slotCall.example, call }, {}),
      ]),
      'The async client uses the exact same interface. If you pass a [`PathLike`](https://docs.python.org/3/library/os.html#os.PathLike) instance, the file contents will be read asynchronously automatically.',
    ].join('\n\n');
  }

  /**
   * Writes the error-handling section: the classes, the example with the `errors` (else `default`)
   * slot's call, and the status-to-class table of the generated runtime.
   *
   * @param context - the section context.
   */
  buildErrors(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const slotCall = snippet.findCall(context, 'errors');
    const lines = [
      '## Handling errors',
      `When the library is unable to connect to the API (for example, due to network connection problems or a timeout), a subclass of \`${packageName}.APIConnectionError\` is raised.`,
      `When the API returns a non-success status code (that is, 4xx or 5xx\nresponse), a subclass of \`${packageName}.APIStatusError\` is raised, containing \`status_code\` and \`response\` properties.`,
      `All errors inherit from \`${packageName}.APIError\`.`,
    ];
    if (slotCall !== null) {
      lines.push(
        snippet.fence([
          `import ${packageName}`,
          `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
          '',
          snippet.renderClientWithOptions(model, []),
          '',
          'try:',
          `${pythonIndent}${snippet.renderCallVia(model, slotCall, {})}`,
          `except ${packageName}.APIConnectionError as e:`,
          `${pythonIndent}print("The server could not be reached")`,
          `${pythonIndent}print(e.__cause__)  # an underlying Exception, likely raised within httpx.`,
          `except ${packageName}.RateLimitError as e:`,
          `${pythonIndent}print("A 429 status code was received; we should back off a bit.")`,
          `except ${packageName}.APIStatusError as e:`,
          `${pythonIndent}print("Another non-200-range status code was received")`,
          `${pythonIndent}print(e.status_code)`,
          `${pythonIndent}print(e.response)`,
        ]),
      );
    }
    lines.push(
      'Error codes are as follows:',
      [
        '| Status Code | Error Type                 |',
        '| ----------- | -------------------------- |',
        '| 400         | `BadRequestError`          |',
        '| 401         | `AuthenticationError`      |',
        '| 403         | `PermissionDeniedError`    |',
        '| 404         | `NotFoundError`            |',
        '| 422         | `UnprocessableEntityError` |',
        '| 429         | `RateLimitError`           |',
        '| >=500       | `InternalServerError`      |',
        '| N/A         | `APIConnectionError`       |',
      ].join('\n'),
    );
    return lines.join('\n\n');
  }

  /**
   * Writes the retries section, with the default taken from the SDK model and the per-request
   * override on the `retries` slot's call (`O README.md:149-167@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildRetries(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const { maxRetries } = model.client.retryPolicy;
    const slotCall = snippet.findCall(context, 'retries');
    return [
      '### Retries',
      `Certain errors are automatically retried ${maxRetries} times by default, with a short exponential backoff.\nConnection errors (for example, due to a network connectivity problem), 408 Request Timeout, 409 Conflict,\n429 Rate Limit, and >=500 Internal errors are all retried by default.`,
      'You can use the `max_retries` option to configure or disable retry settings:',
      snippet.fence([
        `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
        '',
        '# Configure the default for all requests:',
        snippet.renderClientWithOptions(model, [`# default is ${maxRetries}`, 'max_retries=0,']),
        ...(slotCall === null
          ? []
          : [
              '',
              '# Or, configure per-request:',
              snippet.renderCallVia(model, slotCall, { options: 'max_retries=5' }),
            ]),
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the timeouts section, with the default taken from the SDK model and the per-request
   * override on the `timeouts` slot's call (`O README.md:170-195@b90fe1f`).
   *
   * @param context - the section context.
   * @remarks
   * The default is worded as O words one minute, and any other value in minutes or seconds
   * (UNCONFIRMED: A's ten minutes is worded the same way, `A _constants.py:8@40155da`). "Retried
   * twice" is O's wording of two retries; another count is written as a number (UNCONFIRMED).
   */
  buildTimeouts(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const defaultTimeout = this.describeDuration(model.client.timeoutMs);
    const { maxRetries } = model.client.retryPolicy;
    const slotCall = snippet.findCall(context, 'timeouts');
    const variable = model.readme.clientVariableName;
    const className = snippet.toClientClassName(model, false);
    return [
      '### Timeouts',
      `By default requests time out after ${defaultTimeout}. You can configure this with a \`timeout\` option,\nwhich accepts a float or an [\`httpx.Timeout\`](https://www.python-httpx.org/advanced/timeouts/#fine-tuning-the-configuration) object:`,
      snippet.fence([
        `from ${packageName} import ${className}`,
        '',
        '# Configure the default for all requests:',
        snippet.renderClientWithOptions(model, [
          `# 20 seconds (default is ${defaultTimeout})`,
          'timeout=20.0,',
        ]),
        '',
        '# More granular control:',
        `${variable} = ${className}(`,
        `${pythonIndent}timeout=httpx.Timeout(60.0, read=5.0, write=10.0, connect=2.0),`,
        ')',
        ...(slotCall === null
          ? []
          : [
              '',
              '# Override per-request:',
              snippet.renderCallVia(model, slotCall, { options: 'timeout=5.0' }),
            ]),
      ]),
      'On timeout, an `APITimeoutError` is thrown.',
      `Note that requests that time out are [retried ${maxRetries === 2 ? 'twice' : `${maxRetries} times`} by default](#retries).`,
    ].join('\n\n');
  }

  /**
   * Writes one pagination example: the sync or the async loop over every item.
   *
   * @param context - the section context.
   * @param slotCall - the `pagination` slot's call.
   * @param isAsync - whether it is the async client's.
   */
  private buildPageLoopExample(
    context: IReadmeSectionContext,
    slotCall: IReadmeSlotCall,
    isAsync: boolean,
  ): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const item = slotCall.example.assignTo ?? defaultItemName;
    const call = snippet.renderCallVia(model, slotCall, {});
    const head = isAsync
      ? this.languageProfile.renderAsyncIteration(item, call)
      : this.languageProfile.renderIteration(item, call);
    const loopComment = isAsync
      ? '# Iterate through items across all pages, issuing requests as needed.'
      : '# Automatically fetches more pages as needed.';
    const loopBody = isAsync
      ? [`${pythonIndent}all_${item}s.append(${item})`]
      : [
          `${pythonIndent}# Do something with ${item} here`,
          `${pythonIndent}all_${item}s.append(${item})`,
        ];
    const body = [`all_${item}s = []`, loopComment, head, ...loopBody, `print(all_${item}s)`];
    const className = snippet.toClientClassName(model, isAsync);
    const construction = `${model.readme.clientVariableName} = ${className}()`;
    return snippet.fence(
      isAsync
        ? [
            'import asyncio',
            `from ${packageName} import ${className}`,
            '',
            construction,
            '',
            '',
            'async def main() -> None:',
            ...body.map((line) => `${pythonIndent}${line}`),
            '',
            '',
            'asyncio.run(main())',
          ]
        : [`from ${packageName} import ${className}`, '', construction, '', ...body],
    );
  }

  /**
   * Words a duration as O words its default timeout, `1 minute`.
   *
   * @param milliseconds - the duration.
   * @returns whole minutes when it is a whole number of them, else seconds.
   */
  private describeDuration(milliseconds: number): string {
    if (milliseconds % millisecondsPerMinute === 0) {
      const minutes = milliseconds / millisecondsPerMinute;
      return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    }
    return `${milliseconds / millisecondsPerSecond} seconds`;
  }
}
