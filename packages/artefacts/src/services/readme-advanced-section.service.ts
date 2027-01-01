import type { ReadmeExampleName } from '@stainlex/config';
import { BrowserState } from '@stainlex/sdk-model';
import {
  type ClientConstructionRenderService,
  type ILanguageProfile,
  ReadmeSectionKind,
} from '@stainlex/writer-kit';

import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { IReadmeSlotSectionText } from '../interfaces/i-readme-slot-section-text.js';
import type { ReadmeSnippetService } from './readme-snippet.service.js';

/** The heading of the group of sections about using the client beyond its methods. */
const advancedUsageHeading = '## Advanced usage';

/**
 * Writes the README's advanced-usage sections: raw responses, default headers, nested params, the
 * HTTP client, logging, undocumented requests and browser support (F34).
 *
 * @remarks
 * The sections of a slot the config may leave unset (`default_headers`, `nested_params`,
 * `http_agent`) are written only when the config sets it, because the slot's example is their
 * substance. Logging, undocumented requests, raw responses and browser support describe what every
 * generated client has, so they are always written. A section never names a request type.
 */
export class ReadmeAdvancedSectionService implements IReadmeSectionSource {
  /**
   * @param readmeSnippetService - builds the code, client construction and calls the sections hold.
   * @param clientConstructionRenderService - writes the client's construction.
   * @param languageProfile - lists the written resources and names their base classes, for the
   *   tree-shaking section.
   */
  constructor(
    private readonly readmeSnippetService: ReadmeSnippetService,
    private readonly clientConstructionRenderService: ClientConstructionRenderService,
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.nestedParams]: (context) => this.buildNestedParams(context),
      [ReadmeSectionKind.advancedUsage]: () => advancedUsageHeading,
      [ReadmeSectionKind.treeShaking]: (context) => this.buildTreeShaking(context),
      [ReadmeSectionKind.rawResponses]: (context) => this.buildRawResponses(context),
      [ReadmeSectionKind.logging]: (context) => this.buildLogging(context),
      [ReadmeSectionKind.undocumentedRequests]: (context) =>
        this.buildUndocumentedRequests(context),
      [ReadmeSectionKind.httpAgent]: (context) => this.buildHttpAgent(context),
      [ReadmeSectionKind.defaultHeaders]: (context) => this.buildDefaultHeaders(context),
      [ReadmeSectionKind.browserSupport]: (context) => this.buildBrowserSupport(context),
    };
  }

  /**
   * Writes the tree-shaking section: `createClient` with the SDK's first top-level resource and its
   * first sub-resource, both read from the SDK model (F21, M5c task 507). It covers what the section
   * of a Stainless README covers (`README.md:199-275@e335bef`), in stainlex's own words, and shows a
   * method call only when the `default` README example calls the first resource, so no call is
   * invented.
   *
   * @param context - the section context.
   * @returns the section, or `null` when `enable_treeshaking` is off, the target has no base
   *   classes, or the SDK writes no top-level resource.
   */
  buildTreeShaking(context: IReadmeSectionContext): string | null {
    const resources = this.languageProfile.listWrittenResources(context.model);
    const firstResource = resources.find(({ names }) => names.length === 1);
    if (
      !context.model.client.isTreeShakable ||
      this.languageProfile.toBaseClassName === undefined ||
      firstResource === undefined
    ) {
      return null;
    }
    const firstSubresource = resources.find(({ names }) => names.length > 1);
    const imported = [
      { name: firstResource.className, filePath: firstResource.filePath },
      ...(firstSubresource === undefined
        ? []
        : [
            {
              name: this.languageProfile.toBaseClassName(firstSubresource.className),
              filePath: firstSubresource.filePath,
            },
          ]),
    ];
    const slotCall = this.readmeSnippetService.findSlotCall(context, 'default');
    const callLines =
      slotCall?.call.callee.startsWith(`client.${firstResource.propertyPath.join('.')}.`) === true
        ? ['', `await ${this.readmeSnippetService.renderCall(slotCall.call)};`]
        : [];
    return [
      '### Tree shaking',
      `Instead of the full client, \`createClient\` builds one with only the resources you name, so a bundler can leave out the rest. Each resource has two classes: the full one (\`${firstResource.className}\`), which brings its sub-resources, and a base one (\`${this.languageProfile.toBaseClassName(firstResource.className)}\`), which does not.`,
      this.readmeSnippetService.fence([
        `import { createClient } from '${context.packageName}/tree-shakable';`,
        ...imported.map(
          ({ name, filePath }) =>
            `import { ${name} } from '${context.packageName}/${filePath.replace(/^src\//, '').replace(/\.ts$/, '')}';`,
        ),
        '',
        'const client = createClient({',
        `  resources: [${imported.map(({ name }) => name).join(', ')}],`,
        '});',
        ...callLines,
      ]),
      `The client is typed from the resources you pass, so TypeScript rejects a resource you left out. \`Partial${context.model.client.className}\` names that type when you need to write it.`,
    ].join('\n\n');
  }

  /**
   * Writes the raw-response section from the `raw_response` slot's call: `asResponse()` and
   * `withResponse()`, which every client method has.
   *
   * @param context - the section context.
   */
  buildRawResponses(context: IReadmeSectionContext): string {
    const lines = [
      '### Raw responses',
      'A method returns a promise with two more ways to reach the HTTP response. `.asResponse()` resolves when the headers arrive and leaves the body unread; `.withResponse()` waits for the body and resolves to the parsed data and the response together.',
    ];
    const slotCall = this.readmeSnippetService.findSlotCall(context, 'raw_response');
    if (slotCall !== null) {
      const call = this.readmeSnippetService.renderCall(slotCall.call);
      lines.push(
        this.readmeSnippetService.fence([
          `const raw = await ${call}.asResponse();`,
          "console.log(raw.status, raw.headers.get('content-type'));",
          '',
          `const { data, response } = await ${call}.withResponse();`,
          'console.log(response.status);',
          'console.log(data);',
        ]),
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes the default-headers section.
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `default_headers` slot.
   */
  buildDefaultHeaders(context: IReadmeSectionContext): string | null {
    return this.buildSlotSection(context, 'default_headers', {
      heading: '### Default headers',
      prose:
        'Headers sent with every request are set with the `defaultHeaders` option, and one request can add its own with `headers`:',
      clientOptions: [
        {
          name: 'defaultHeaders',
          valueSource: "{ 'X-My-Header': 'my-value' }",
          comment: null,
        },
      ],
      requestComment: 'Or, add headers to one request:',
      requestOptions: "{ headers: { 'X-My-Header': 'my-value' } }",
    });
  }

  /**
   * Writes the nested-params section from the `nested_params` slot's call, its result logged when
   * the slot has a `response_property`, as Python's section prints it (the form is UNCONFIRMED).
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `nested_params` slot.
   */
  buildNestedParams(context: IReadmeSectionContext): string | null {
    const slotCall = this.readmeSnippetService.findOwnSlotCall(context, 'nested_params');
    if (slotCall === null) {
      return null;
    }
    return [
      '### Nested params',
      'Parameters that are objects or arrays are written as plain object and array literals, and the compiler checks them against the method.',
      this.readmeSnippetService.fence(
        slotCall.example.responseProperty === null
          ? [`await ${this.readmeSnippetService.renderCall(slotCall.call)};`]
          : this.readmeSnippetService.renderResultLines(slotCall),
      ),
    ].join('\n\n');
  }

  /**
   * Writes the section on passing `fetchOptions` to the client or to one request.
   *
   * @param context - the section context.
   * @returns the section, or `null` when the config sets no `http_agent` slot.
   */
  buildHttpAgent(context: IReadmeSectionContext): string | null {
    return this.buildSlotSection(context, 'http_agent', {
      heading: '### Configuring the HTTP client',
      prose:
        "The `fetchOptions` option is passed to every `fetch` call, which is where a proxy `dispatcher` from `undici` goes. A request can give its own, which are laid over the client's:",
      clientOptions: [{ name: 'fetchOptions', valueSource: '{ keepalive: true }', comment: null }],
      requestComment: 'Or, for one request:',
      requestOptions: '{ fetchOptions: { keepalive: true } }',
    });
  }

  /**
   * Writes the logging section: the `logLevel` option, the `<PREFIX>_LOG` variable and the `logger`.
   *
   * @param context - the section context.
   */
  buildLogging(context: IReadmeSectionContext): string {
    const { model } = context;
    return [
      '### Logging',
      `The client logs at \`warn\` by default. Set the \`logLevel\` option, or the \`${model.client.environmentVariablePrefix}_LOG\` environment variable, to \`debug\`, \`info\`, \`warn\`, \`error\` or \`off\`. Credentials are written as \`***\`.`,
      this.readmeSnippetService.fence([
        this.clientConstructionRenderService.build(model, [
          {
            name: 'logLevel',
            valueSource: "'debug'",
            comment: 'log every request and response',
          },
        ]),
      ]),
      'Pass a `logger` with `debug`, `info`, `warn` and `error` methods to write the lines somewhere other than `console`.',
    ].join('\n\n');
  }

  /**
   * Writes the section on calling an endpoint that has no method.
   *
   * @param context - the section context, for the client's name.
   */
  buildUndocumentedRequests(context: IReadmeSectionContext): string {
    const variable = context.model.readme.clientVariableName;
    return [
      '### Calling an endpoint that has no method',
      'For an endpoint the SDK does not wrap, call `.get`, `.post`, `.patch`, `.put` or `.delete` on the client with the path. The request is authenticated, retried and timed out like any method call.',
      this.readmeSnippetService.fence([
        `await ${variable}.post('/example/path', {`,
        '  body: { example: true },',
        "  query: { debug: '1' },",
        '});',
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the browser-support section from the client's browser state (task 117).
   *
   * @param context - the section context.
   * @remarks
   * The wording is stainlex's own and UNCONFIRMED against Stainless (D38). `disallow` and
   * `dangerous_allow` say that construction throws, the second with the opt-in;
   * `allow` says the client can run there and warns that what it sends is visible to the page.
   */
  buildBrowserSupport(context: IReadmeSectionContext): string {
    const { model } = context;
    const lines = ['### Browser support'];
    if (model.client.browser.state === BrowserState.allow) {
      lines.push(
        'The client can be constructed in a browser. Anything it sends, credentials included, is visible to every user of the page, so keep secrets out of browser code.',
      );
    } else if (model.client.browser.state === BrowserState.disallow) {
      lines.push(
        'The client throws when it is constructed in a browser-like environment, because every user of the page could read the credentials it sends. Call the API from your server.',
      );
    } else {
      lines.push(
        'The client throws when it is constructed in a browser-like environment, because every user of the page could read the credentials it sends. If you accept that risk, opt in:',
        this.readmeSnippetService.fence([
          this.clientConstructionRenderService.build(model, [
            { name: 'dangerouslyAllowBrowser', valueSource: 'true', comment: null },
          ]),
        ]),
      );
    }
    return lines.join('\n\n');
  }

  /**
   * Writes a section that exists only when the config sets its slot: a sentence, then the option
   * on the client and on the slot's call.
   *
   * @param context - the section context.
   * @param slot - the slot the section shows.
   * @param section - the heading, the sentence and the client and per-request option text.
   * @returns the section, or `null` when the config does not set the slot.
   */
  private buildSlotSection(
    context: IReadmeSectionContext,
    slot: ReadmeExampleName,
    section: IReadmeSlotSectionText,
  ): string | null {
    if (this.readmeSnippetService.findOwnSlotCall(context, slot) === null) {
      return null;
    }
    return [
      section.heading,
      section.prose,
      this.readmeSnippetService.buildOptionExample(context, slot, section),
    ].join('\n\n');
  }
}
