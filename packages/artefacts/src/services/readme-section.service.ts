import { hasPaginatedMethod } from '@stainlex/sdk-model';
import {
  type ClientConstructionRenderService,
  type ILanguageProfile,
  type MethodCallRenderService,
  ReadmeSectionKind,
} from '@stainlex/writer-kit';

import { defaultItemName, defaultResultName } from '../constants/readme-example-names.constant.js';
import { stainlexSiteUrl } from '../constants/stainlex-site-url.constant.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import {
  type IReadmeSectionSource,
  type ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { ReadmeSnippetService } from './readme-snippet.service.js';

/** A property name that reads as `.name`; any other reads as `['name']`. */
const identifierPattern = /^[A-Za-z_$][\w$]*$/;

/** The title a `readme_title` that is only the product name is given. */
const titleSuffix = 'API Library';

/**
 * Writes the README's sections, each one only when the SDK has the feature it describes (F34).
 *
 * @remarks
 * Every section reads the example of its own `readme.example_requests` slot, else `default`'s, and
 * is written without a call when neither exists, because inventing a call would mean inventing its
 * arguments. The keys honoured are exactly the ones rendered here: `readme_title`, `screencast`,
 * `include_stainless_attribution`, `default_client_example_name`, every slot's `type`, `endpoint`
 * and `params`, `assign_to` and `response_property` where a section assigns or logs the result
 * (`default`, `headline`), `assign_to` where it names the result or each item (`errors`,
 * `pagination`) and `errors.example_properties`. A section never names a request type: those
 * names belong to the types the model's type positions give, not to the README.
 */
export class ReadmeSectionService implements IReadmeSectionSource {
  /**
   * @param readmeSnippetService - builds the code, client construction and calls the sections hold.
   * @param methodCallRenderService - renders a config value as a TypeScript literal.
   * @param clientConstructionRenderService - writes the client's construction.
   * @param languageProfile - the target profile, which writes the heads of the loops.
   */
  constructor(
    private readonly readmeSnippetService: ReadmeSnippetService,
    private readonly methodCallRenderService: MethodCallRenderService,
    private readonly clientConstructionRenderService: ClientConstructionRenderService,
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.introduction]: (context) => this.buildIntroduction(context),
      [ReadmeSectionKind.mcpServer]: ({ model }) =>
        this.languageProfile.renderMcpServerSection?.(model) ?? null,
      [ReadmeSectionKind.installation]: (context) => this.buildInstallation(context),
      [ReadmeSectionKind.usage]: (context) => this.buildUsage(context),
      [ReadmeSectionKind.errors]: (context) => this.buildErrors(context),
      [ReadmeSectionKind.retries]: (context) => this.buildRetries(context),
      [ReadmeSectionKind.timeouts]: (context) => this.buildTimeouts(context),
      [ReadmeSectionKind.pagination]: (context) => this.buildPagination(context),
      [ReadmeSectionKind.versioning]: () => this.buildVersioning(),
      [ReadmeSectionKind.requirements]: () => this.buildRequirements(),
      [ReadmeSectionKind.attribution]: (context) => this.buildAttribution(context),
    };
  }

  /**
   * Writes the title, the screencast, the one-line description and the documentation link.
   *
   * @param context - the section context.
   * @remarks
   * The heading is `<readme_title> API Library`, as the config reference says; a title that
   * already ends in `API Library` is kept as written, because whether the config holds the product
   * name or the whole heading is UNCONFIRMED (D38). With no `readme_title` it is
   * `<Client> TypeScript API Library`. The screencast is a `<video>` element, UNCONFIRMED against
   * how Stainless embeds it.
   */
  buildIntroduction(context: IReadmeSectionContext): string {
    const { model } = context;
    const { className } = model.client;
    const { title, screencastUrl } = model.readme;
    let heading = `${className} TypeScript ${titleSuffix}`;
    if (title !== null) {
      const isWholeHeading = title.endsWith(titleSuffix);
      heading = isWholeHeading ? title : `${title} ${titleSuffix}`;
    }
    const lines = [
      `# ${heading}`,
      `This library provides convenient access to the ${className} REST API from server-side TypeScript or JavaScript.`,
    ];
    if (screencastUrl !== null) {
      lines.push(`<video src="${screencastUrl}" controls></video>`);
    }
    if (model.docsUrl !== null) {
      lines.push(
        `The REST API documentation can be found at [${model.docsUrl}](${model.docsUrl}).`,
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes the install command.
   *
   * @param context - the section context, for the package name.
   */
  buildInstallation(context: IReadmeSectionContext): string {
    return [
      '## Installation',
      ['```sh', `npm install ${context.packageName}`, '```'].join('\n'),
    ].join('\n\n');
  }

  /**
   * Writes the usage section: the import, the client, and the `headline` (else `default`) example
   * with its result assigned and its `response_property` logged.
   *
   * @param context - the section context.
   */
  buildUsage(context: IReadmeSectionContext): string {
    const { model, packageName } = context;
    const code = [
      `import ${model.client.className} from '${packageName}';`,
      '',
      this.clientConstructionRenderService.build(model, []),
    ];
    const slotCall =
      this.readmeSnippetService.findSlotCall(context, 'headline') ??
      this.readmeSnippetService.findSlotCall(context, 'default');
    if (slotCall !== null) {
      const result = slotCall.example.assignTo ?? defaultResultName;
      const logged =
        slotCall.example.responseProperty === null
          ? result
          : `${result}${this.buildPropertyAccess(slotCall.example.responseProperty)}`;
      code.push(
        '',
        'async function main() {',
        `  const ${result} = await ${this.readmeSnippetService.renderCall(slotCall.call)};`,
        `  console.log(${logged});`,
        '}',
        '',
        'main();',
      );
    }
    return ['## Usage', this.readmeSnippetService.fence(code)].join('\n\n');
  }

  /**
   * Writes the error-handling section and the status-to-class table of the generated runtime.
   *
   * @param context - the section context.
   * @remarks
   * `errors.example_properties` is shown as the error body, `err.error`, written as a literal in a
   * comment. What Stainless shows for it is undocumented beyond "response properties shown in the
   * error example" (UNCONFIRMED, D38).
   */
  buildErrors(context: IReadmeSectionContext): string {
    const lines = [
      '## Handling errors',
      'When the library is unable to connect to the API, or if the API returns a non-success status code (a 4xx or 5xx response), a subclass of `APIError` is thrown.',
    ];
    const slotCall = this.readmeSnippetService.findSlotCall(context, 'errors');
    if (slotCall !== null) {
      const { exampleProperties, assignTo } = slotCall.example;
      const errorBody =
        exampleProperties === null
          ? []
          : [
              `    console.log(err.error); // ${this.methodCallRenderService.toLiteral(exampleProperties)}`,
            ];
      lines.push(
        this.readmeSnippetService.fence([
          `const ${assignTo ?? defaultResultName} = await ${this.readmeSnippetService.renderCall(slotCall.call)}.catch(async (err) => {`,
          `  if (err instanceof ${context.model.client.className}.APIError) {`,
          '    console.log(err.status); // 400',
          "    console.log(err.headers); // {server: 'nginx', ...}",
          ...errorBody,
          '  } else {',
          '    throw err;',
          '  }',
          '});',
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
        '| 409         | `ConflictError`            |',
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
   * override on the `retries` slot's call.
   *
   * @param context - the section context.
   */
  buildRetries(context: IReadmeSectionContext): string {
    const { maxRetries } = context.model.client.retryPolicy;
    return [
      '### Retries',
      `Certain errors are automatically retried ${maxRetries} times by default, with a short exponential backoff. Connection errors (for example, due to a network connectivity problem), 408 Request Timeout, 409 Conflict, 429 Rate Limit, and >=500 Internal errors are all retried by default.`,
      'You can use the `maxRetries` option to configure or disable this:',
      this.readmeSnippetService.buildOptionExample(context, 'retries', {
        clientOptions: [
          { name: 'maxRetries', valueSource: '0', comment: `default is ${maxRetries}` },
        ],
        requestComment: 'Or, configure per-request:',
        requestOptions: '{ maxRetries: 5 }',
      }),
    ].join('\n\n');
  }

  /**
   * Writes the timeouts section, with the default taken from the SDK model and the per-request
   * override on the `timeouts` slot's call.
   *
   * @param context - the section context.
   */
  buildTimeouts(context: IReadmeSectionContext): string {
    const defaultSeconds = context.model.client.timeoutMs / 1000;
    return [
      '### Timeouts',
      `Requests time out after ${defaultSeconds} seconds by default. You can configure this with a \`timeout\` option, in milliseconds, which applies to each attempt of a request:`,
      this.readmeSnippetService.buildOptionExample(context, 'timeouts', {
        clientOptions: [
          {
            name: 'timeout',
            valueSource: '20 * 1000',
            comment: `20 seconds (default is ${defaultSeconds} seconds)`,
          },
        ],
        requestComment: 'Override per-request:',
        requestOptions: '{ timeout: 5 * 1000 }',
      }),
      'On timeout, an `APIConnectionTimeoutError` is thrown once the attempts, retries included, have all timed out.',
    ].join('\n\n');
  }

  /**
   * Writes the pagination section: auto-pagination with `for await`, then one page at a time.
   *
   * @param context - the section context.
   * @returns the section, or `null` when no method of the SDK is paginated. Only the `pagination`
   *   slot's own example is shown, and only when its method is paginated, because `default` is
   *   not necessarily a list call; without one the section has prose and no call.
   */
  buildPagination(context: IReadmeSectionContext): string | null {
    if (!hasPaginatedMethod(context.model.client.methods, context.model.resources)) {
      return null;
    }
    const lines = [
      '## Pagination',
      `List methods in the ${context.model.client.className} API are paginated, and return a page that is also an async iterable of its items across every page.`,
    ];
    const slotCall = this.readmeSnippetService.findOwnSlotCall(context, 'pagination');
    if (slotCall !== null && slotCall.call.method.pagination !== null) {
      const call = this.readmeSnippetService.renderCall(slotCall.call);
      const item = slotCall.example.assignTo ?? defaultItemName;
      lines.push(
        'You can use the `for await … of` syntax to iterate through items across all pages:',
        this.readmeSnippetService.fence([
          this.languageProfile.renderAsyncIteration(item, call),
          `  console.log(${item});`,
          '}',
        ]),
        'Alternatively, you can request a single page at a time:',
        this.readmeSnippetService.fence([
          `let page = await ${call};`,
          this.languageProfile.renderIteration(item, 'page.getPaginatedItems()'),
          `  console.log(${item});`,
          '}',
          '',
          'while (page.hasNextPage()) {',
          '  page = await page.getNextPage();',
          '  // ...',
          '}',
        ]),
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes where the package's version is found and how the client reports it.
   *
   * @remarks
   * Only what the generated package does is stated: the `version` of `package.json`, and the
   * `User-Agent` header, which carries it. No release policy is claimed, because stainlex has no
   * source for one on a customer's behalf.
   */
  buildVersioning(): string {
    return [
      '## Versioning',
      'The version of this package is the `version` in its `package.json`. The client sends it in the `User-Agent` header of every request.',
    ].join('\n\n');
  }

  /**
   * Writes the supported TypeScript and Node versions.
   */
  buildRequirements(): string {
    return [
      '## Requirements',
      'TypeScript >= 4.9 is supported.',
      'Node.js 18 or later is supported. The library depends on nothing else: it uses the global `fetch`.',
    ].join('\n\n');
  }

  /**
   * Writes the attribution line.
   *
   * @param context - the section context.
   * @returns the line, or `null` when `readme.include_stainless_attribution` is `false`. It links
   *   stainlex's site, `stainlexSiteUrl`, as the generator of the SDK and names Stainless only as
   *   the product stainlex is an open-source alternative to (key mapping, F34). The wording is
   *   stainlex's own, set by the maintainer (2026-12-17), and UNCONFIRMED against any Stainless
   *   text (D38).
   */
  buildAttribution(context: IReadmeSectionContext): string | null {
    return context.model.readme.includeAttribution
      ? `This SDK was generated with [stainlex](${stainlexSiteUrl}), the open-source Stainless alternative.`
      : null;
  }

  /**
   * Writes the access to a response property: `.name`, or `['name']` when it is not an identifier.
   *
   * @param property - the property's wire name.
   */
  private buildPropertyAccess(property: string): string {
    return identifierPattern.test(property) ? `.${property}` : `['${property}']`;
  }
}
