import { pythonRawStreamingSlot } from '@stainlex/config';
import type { ISdkModel } from '@stainlex/sdk-model';
import { ReadmeSectionKind } from '@stainlex/writer-kit';

import { defaultParsedResultName, pythonIndent } from '../constants/python-readme.constant.js';
import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { PythonReadmeSnippetService } from './python-readme-snippet.service.js';

/** The heading of the group of sections about using the client beyond its methods. */
const advancedHeading = '## Advanced';

/**
 * Writes the Python README's Advanced sections, Versioning, Requirements and Contributing (F34).
 *
 * @remarks
 * Every text is O's (`O README.md:197-360@b90fe1f`) with the SDK's names substituted, in the order
 * O has them. Three substitutions are not a name: the link to the response classes is the repository's
 * `tree/main` link, and the invitation to open an issue links its issues (`H README.md:347,349,455@9be4f05`),
 * both when `production_repo` resolves a repository, else relative to the package and unlinked (what
 * Stainless writes without one is UNCONFIRMED); and the Contributing section is the one I, L and GP end with
 * (`I README.md:446-448@12b6674`, `L README.md:525-527@a345491`, `GP README.md:472-474@a64efa1`),
 * linking the `CONTRIBUTING.md` the target writes (task 1349). The HTTP client section is written without a
 * `http_agent` slot call, as O's example sets two client options and calls no method. The
 * `raw_response` slot's call, else `default`'s, is shown in the raw response example, and in the
 * streaming response example unless `readme.example_requests.python.raw_streaming_response` is set
 * (UNCONFIRMED: the config reference says only that it is a Python-only raw streaming example).
 */
export class PythonReadmeAdvancedSectionService implements IReadmeSectionSource {
  /**
   * @param pythonReadmeSnippetService - builds the client constructions and the calls.
   */
  constructor(private readonly pythonReadmeSnippetService: PythonReadmeSnippetService) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.advancedUsage]: () => advancedHeading,
      [ReadmeSectionKind.logging]: (context) => this.buildLogging(context),
      [ReadmeSectionKind.nullOrMissing]: () => this.buildNullOrMissing(),
      [ReadmeSectionKind.rawResponses]: (context) => this.buildRawResponses(context),
      [ReadmeSectionKind.undocumentedRequests]: (context) =>
        this.buildUndocumentedRequests(context),
      [ReadmeSectionKind.httpAgent]: (context) => this.buildHttpClient(context),
      [ReadmeSectionKind.httpResources]: (context) => this.buildHttpResources(context),
      [ReadmeSectionKind.versioning]: (context) => this.buildVersioning(context),
      [ReadmeSectionKind.requirements]: (context) => this.buildRequirements(context),
      [ReadmeSectionKind.contributing]: () => this.buildContributing(),
    };
  }

  /**
   * Writes the logging section (`O README.md:199-210@b90fe1f`).
   *
   * @param context - the section context, for the environment variable's prefix.
   */
  buildLogging(context: IReadmeSectionContext): string {
    const variable = `${context.model.client.environmentVariablePrefix}_LOG`;
    return [
      '### Logging',
      'We use the standard library [`logging`](https://docs.python.org/3/library/logging.html) module.',
      `You can enable logging by setting the environment variable \`${variable}\` to \`info\`.`,
      this.pythonReadmeSnippetService.fenceAs('shell', [`$ export ${variable}=info`]),
      'Or to `debug` for more verbose logging.',
    ].join('\n\n');
  }

  /**
   * Writes how to tell `None` from a missing field (`O README.md:212-222@b90fe1f`).
   */
  buildNullOrMissing(): string {
    return [
      '### How to tell whether `None` means `null` or missing',
      'In an API response, a field may be explicitly `null`, or missing entirely; in either case, its value is `None` in this library. You can differentiate the two cases with `.model_fields_set`:',
      this.pythonReadmeSnippetService.fenceAs('py', [
        'if response.my_field is None:',
        "  if 'my_field' not in response.model_fields_set:",
        '    print(\'Got json like {}, without a "my_field" key present at all.\')',
        '  else:',
        '    print(\'Got json like {"my_field": null}.\')',
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the raw and streamed response sections from the `raw_response` slot's call
   * (`O README.md:224-257@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildRawResponses(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const slotCall = snippet.findCall(context, 'raw_response');
    const streamingCall = snippet.findOwnCall(context, pythonRawStreamingSlot) ?? slotCall;
    const variable = model.readme.clientVariableName;
    const lines = [
      '### Accessing raw response data (e.g. headers)',
      `The "raw" Response object can be accessed by prefixing \`.with_raw_response.\` to any HTTP method call${slotCall === null ? '.' : ', e.g.,'}`,
    ];
    if (slotCall !== null) {
      const parsed = slotCall.example.assignTo ?? defaultParsedResultName;
      const call = snippet.renderCallVia(model, slotCall, {});
      lines.push(
        snippet.fenceAs('py', [
          `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
          '',
          snippet.renderClientWithOptions(model, []),
          `response = ${snippet.renderCallVia(model, slotCall, { accessor: 'with_raw_response' })}`,
          "print(response.headers.get('X-My-Header'))",
          '',
          `${parsed} = response.parse()  # get the object that \`${call.slice(variable.length + 1)}\` would have returned`,
          `print(${parsed})`,
        ]),
      );
    }
    lines.push(
      ...this.renderResponseClassLines(model, packageName),
      '#### `.with_streaming_response`',
      'The above interface eagerly reads the full response body when you make the request, which may not always be what you want.',
      'To stream the response body, use `.with_streaming_response` instead, which requires a context manager and only reads the response body once you call `.read()`, `.text()`, `.json()`, `.iter_bytes()`, `.iter_text()`, `.iter_lines()` or `.parse()`. In the async client, these are async methods.',
    );
    if (streamingCall !== null) {
      lines.push(
        snippet.fence([
          `with ${snippet.renderCallVia(model, streamingCall, { accessor: 'with_streaming_response' })} as response:`,
          `${pythonIndent}print(response.headers.get("X-My-Header"))`,
          '',
          `${pythonIndent}for line in response.iter_lines():`,
          `${pythonIndent}${pythonIndent}print(line)`,
        ]),
      );
    }
    lines.push('The context manager is required so that the response will reliably be closed.');
    return lines.join('\n\n');
  }

  /**
   * Writes the undocumented-requests sections (`O README.md:259-292@b90fe1f`).
   *
   * @param context - the section context, for the client's variable.
   */
  buildUndocumentedRequests(context: IReadmeSectionContext): string {
    const variable = context.model.readme.clientVariableName;
    return [
      '### Making custom/undocumented requests',
      'This library is typed for convenient access to the documented API.',
      'If you need to access undocumented endpoints, params, or response properties, the library can still be used.',
      '#### Undocumented endpoints',
      'To make requests to undocumented endpoints, you can make requests using `client.get`, `client.post`, and other\nhttp verbs. Options on the client will be respected (such as retries) when making this request.',
      this.pythonReadmeSnippetService.fenceAs('py', [
        'import httpx',
        '',
        `response = ${variable}.post(`,
        '    "/foo",',
        '    cast_to=httpx.Response,',
        '    body={"my_param": True},',
        ')',
        '',
        'print(response.headers.get("x-foo"))',
      ]),
      '#### Undocumented request params',
      'If you want to explicitly send an extra param, you can do so with the `extra_query`, `extra_body`, and `extra_headers` request\noptions.',
      '#### Undocumented response properties',
      'To access undocumented response properties, you can access the extra fields like `response.unknown_prop`. You\ncan also get all the extra fields on the Pydantic model as a dict with\n[`response.model_extra`](https://docs.pydantic.dev/latest/api/base_model/#pydantic.BaseModel.model_extra).',
    ].join('\n\n');
  }

  /**
   * Writes the HTTP client section (`O README.md:294-322@b90fe1f`).
   *
   * @param context - the section context, for the base URL's environment variable.
   */
  buildHttpClient(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const className = snippet.toClientClassName(model, false);
    return [
      '### Configuring the HTTP client',
      'You can directly override the [httpx client](https://www.python-httpx.org/api/#client) to customize it for your use case, including:',
      [
        '- Support for [proxies](https://www.python-httpx.org/advanced/proxies/)',
        '- Custom [transports](https://www.python-httpx.org/advanced/transports/)',
        '- Additional [advanced](https://www.python-httpx.org/advanced/clients/) functionality',
      ].join('\n'),
      snippet.fence([
        'import httpx',
        `from ${packageName} import ${className}, DefaultHttpxClient`,
        '',
        `${model.readme.clientVariableName} = ${className}(`,
        `${pythonIndent}# Or use the \`${model.client.environmentVariablePrefix}_BASE_URL\` env var`,
        `${pythonIndent}base_url="http://my.test.server.example.com:8083",`,
        `${pythonIndent}http_client=DefaultHttpxClient(`,
        `${pythonIndent}${pythonIndent}proxy="http://my.test.proxy.example.com",`,
        `${pythonIndent}${pythonIndent}transport=httpx.HTTPTransport(local_address="0.0.0.0"),`,
        `${pythonIndent}),`,
        ')',
      ]),
      'You can also customize the client on a per-request basis by using `with_options()`:',
      snippet.fence([
        `${model.readme.clientVariableName}.with_options(http_client=DefaultHttpxClient(...))`,
      ]),
    ].join('\n\n');
  }

  /**
   * Writes how to close the HTTP client (`O README.md:324-336@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildHttpResources(context: IReadmeSectionContext): string {
    const snippet = this.pythonReadmeSnippetService;
    const { model, packageName } = context;
    const className = snippet.toClientClassName(model, false);
    return [
      '### Managing HTTP resources',
      'By default the library closes underlying HTTP connections whenever the client is [garbage collected](https://docs.python.org/3/reference/datamodel.html#object.__del__). You can manually close the client using the `.close()` method if desired, or with a context manager that closes when exiting.',
      snippet.fenceAs('py', [
        `from ${packageName} import ${className}`,
        '',
        `with ${className}() as ${model.readme.clientVariableName}:`,
        '  # make requests here',
        '  ...',
        '',
        '# HTTP client is now closed',
      ]),
    ].join('\n\n');
  }

  /**
   * Reads the SDK's repository from the resolved `production_repo`.
   *
   * @param model - the SDK model.
   * @returns `org/repo` without its `#branch`, or `null` when no repository resolves.
   */
  private readRepository(model: ISdkModel): string | null {
    const [repository = ''] = (model.pythonTarget?.productionRepo ?? '').split('#');
    return repository === '' ? null : repository;
  }

  /**
   * Writes the two lines that name the response classes, each linking `_response.py`: its `tree/main`
   * link in the repository (`H README.md:347,349@9be4f05`), else a path relative to the README.
   *
   * @param model - the SDK model.
   * @param packageName - the Python package.
   * @returns the two lines.
   */
  private renderResponseClassLines(model: ISdkModel, packageName: string): string[] {
    const repository = this.readRepository(model);
    const path = `src/${packageName}/_response.py`;
    const link =
      repository === null ? `./${path}` : `https://github.com/${repository}/tree/main/${path}`;
    return [
      `These methods return an [\`APIResponse\`](${link}) object.`,
      `The async client returns an [\`AsyncAPIResponse\`](${link}) with the same structure, the only difference being \`await\`able methods for reading the response content.`,
    ];
  }

  /**
   * Names the issues page in the feedback invitation (`H README.md:455@9be4f05`, which spells the host
   * `www.github.com`, as the wrapper docstrings do); plain text without a repository.
   *
   * @param model - the SDK model.
   * @returns the Markdown link, or the word `issue`.
   */
  private renderIssuesLink(model: ISdkModel): string {
    const repository = this.readRepository(model);
    return repository === null ? 'issue' : `[issue](https://www.github.com/${repository}/issues)`;
  }

  /**
   * Writes the versioning section and how to read the installed version (`O README.md:334-355@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildVersioning(context: IReadmeSectionContext): string {
    const { packageName } = context;
    return [
      '## Versioning',
      'This package generally follows [SemVer](https://semver.org/spec/v2.0.0.html) conventions, though certain backwards-incompatible changes may be released as minor versions:',
      [
        '1. Changes that only affect static types, without breaking runtime behavior.',
        '2. Changes to library internals which are technically public but not intended or documented for external use. _(Please open a GitHub issue to let us know if you are relying on such internals.)_',
        '3. Changes that we do not expect to impact the vast majority of users in practice.',
      ].join('\n'),
      'We take backwards-compatibility seriously and work hard to ensure you can rely on a smooth upgrade experience.',
      `We are keen for your feedback; please open an ${this.renderIssuesLink(context.model)} with questions, bugs, or suggestions.`,
      '### Determining the installed version',
      "If you've upgraded to the latest version but aren't seeing any new features you were expecting then your python environment is likely still using an older version.",
      'You can determine the version that is being used at runtime with:',
      this.pythonReadmeSnippetService.fenceAs('py', [
        `import ${packageName}`,
        `print(${packageName}.__version__)`,
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the supported Python versions (`O README.md:357-359@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildRequirements(context: IReadmeSectionContext): string {
    const version = this.pythonReadmeSnippetService.findMinimumPythonVersion(context.model);
    return ['## Requirements', `Python ${version} or higher.`].join('\n\n');
  }

  /**
   * Writes the Contributing section, a link to the guide the target writes
   * (`I README.md:446-448@12b6674`, `L README.md:525-527@a345491`).
   */
  buildContributing(): string {
    return ['## Contributing', 'See [the contributing documentation](./CONTRIBUTING.md).'].join(
      '\n\n',
    );
  }
}
