import { type ILanguageProfile, ReadmeSectionKind } from '@stainlex/writer-kit';

import { pythonIndent } from '../constants/python-readme.constant.js';
import type {
  IReadmeSectionSource,
  ReadmeSectionBuilders,
} from '../interfaces/i-readme-section-builders.js';
import type { IReadmeSectionContext } from '../interfaces/i-readme-section-context.js';
import type { PythonReadmeSnippetService } from './python-readme-snippet.service.js';
import type { ReadmeSectionService } from './readme-section.service.js';

/** The sentence that points to the full API, as O writes it under Documentation and Usage. */
const apiMdSentence = 'The full API of this library can be found in [api.md](api.md).';

/**
 * Writes the Python README's opening sections: the title, the documentation link, installation,
 * usage with the sync and the async client, and the types (F34).
 *
 * @remarks
 * Every text is O's (`O README.md:1-107@b90fe1f`) with the SDK's names substituted; where O's text
 * is an artefact of its own client name (a blank line inside the description), I's form is used
 * (`I README.md:1-10@12b6674`). Where the SDK has no README example the section has its prose and
 * no call, because inventing a call would mean inventing its arguments. Two things are not O's:
 * the title is `<Client> Python API library` when `targets.python.readme_title` is unset, and the
 * placeholder of a required option that is not read from the environment (UNCONFIRMED).
 */
export class PythonReadmeIntroSectionService implements IReadmeSectionSource {
  /**
   * @param pythonReadmeSnippetService - builds the client constructions and the call results.
   * @param readmeSectionService - writes the attribution line, which is the same in every language.
   * @param languageProfile - names the options the `.env` advice mentions.
   */
  constructor(
    private readonly pythonReadmeSnippetService: PythonReadmeSnippetService,
    private readonly readmeSectionService: ReadmeSectionService,
    private readonly languageProfile: ILanguageProfile,
  ) {}

  /** {@inheritDoc IReadmeSectionSource.listBuilders} */
  listBuilders(): ReadmeSectionBuilders {
    return {
      [ReadmeSectionKind.introduction]: (context) => this.buildIntroduction(context),
      [ReadmeSectionKind.attribution]: (context) =>
        this.readmeSectionService.buildAttribution(context),
      [ReadmeSectionKind.documentation]: (context) => this.buildDocumentation(context),
      [ReadmeSectionKind.installation]: (context) => this.buildInstallation(context),
      [ReadmeSectionKind.usage]: (context) => this.buildUsage(context),
      [ReadmeSectionKind.asyncUsage]: (context) => this.buildAsyncUsage(context),
      [ReadmeSectionKind.usingTypes]: () => this.buildUsingTypes(),
    };
  }

  /**
   * Writes the title, the PyPI badge and the description (`O README.md:1-9@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildIntroduction(context: IReadmeSectionContext): string {
    const { model } = context;
    const { className } = model.client;
    const libraryName = model.readme.pythonTitle ?? `${className} Python`;
    const distribution = this.pythonReadmeSnippetService.toDistributionName(context);
    const version = this.pythonReadmeSnippetService.findMinimumPythonVersion(model);
    return [
      `# ${libraryName} API library`,
      [
        '<!-- prettier-ignore -->',
        `[![PyPI version](https://img.shields.io/pypi/v/${distribution}.svg?label=pypi%20(stable))](https://pypi.org/project/${distribution}/)`,
      ].join('\n'),
      [
        `The ${libraryName} library provides convenient access to the ${className} REST API from any Python ${version}+`,
        'application. The library includes type definitions for all request params and response fields,',
        'and offers both synchronous and asynchronous clients powered by [httpx](https://github.com/encode/httpx).',
      ].join('\n'),
    ].join('\n\n');
  }

  /**
   * Writes the documentation section (`O README.md:12-14@b90fe1f`).
   *
   * @param context - the section context.
   * @remarks
   * The link's text is the docs URL without its scheme and trailing slash, as O's is
   * `developer.onebusaway.org` for `https://developer.onebusaway.org`; with no docs URL the section
   * has only the `api.md` sentence.
   */
  buildDocumentation(context: IReadmeSectionContext): string {
    const { docsUrl } = context.model;
    const restSentence =
      docsUrl === null
        ? []
        : [
            `The REST API documentation can be found on [${docsUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}](${docsUrl}).`,
          ];
    return ['## Documentation', [...restSentence, apiMdSentence].join(' ')].join('\n\n');
  }

  /**
   * Writes the install command (`O README.md:16-21@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildInstallation(context: IReadmeSectionContext): string {
    return [
      '## Installation',
      this.pythonReadmeSnippetService.fenceAs('sh', [
        '# install from PyPI',
        `pip install ${this.pythonReadmeSnippetService.toDistributionName(context)}`,
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the usage section (`O README.md:23-43@b90fe1f`): the import, the client and the
   * `headline` (else `default`) example with its result kept and its `response_property` printed,
   * then the advice to keep the key in a `.env` file.
   *
   * @param context - the section context.
   */
  buildUsage(context: IReadmeSectionContext): string {
    const { model, packageName } = context;
    const snippet = this.pythonReadmeSnippetService;
    const client = snippet.renderFullClient(model, false);
    const slotCall = snippet.findCall(context, 'headline');
    const code = [
      ...(client.includes('os.environ') ? ['import os'] : []),
      `from ${packageName} import ${snippet.toClientClassName(model, false)}`,
      '',
      client,
      ...(slotCall === null ? [] : ['', ...snippet.renderResultLines(slotCall, false)]),
    ];
    return [
      '## Usage',
      apiMdSentence,
      snippet.fence(code),
      ...this.buildEnvironmentAdvice(context),
    ].join('\n\n');
  }

  /**
   * Writes the async usage section with the aiohttp backend (`O README.md:45-97@b90fe1f`).
   *
   * @param context - the section context.
   */
  buildAsyncUsage(context: IReadmeSectionContext): string {
    const { model, packageName } = context;
    const snippet = this.pythonReadmeSnippetService;
    const syncName = snippet.toClientClassName(model, false);
    const asyncName = snippet.toClientClassName(model, true);
    const client = snippet.renderFullClient(model, true);
    const slotCall = snippet.findCall(context, 'headline');
    const callLines = slotCall === null ? ['...'] : snippet.renderResultLines(slotCall, true);
    const importOs = client.includes('os.environ') ? ['import os'] : [];
    return [
      '## Async usage',
      `Simply import \`${asyncName}\` instead of \`${syncName}\` and use \`await\` with each API call:`,
      snippet.fence([
        ...importOs,
        'import asyncio',
        `from ${packageName} import ${asyncName}`,
        '',
        client,
        '',
        '',
        'async def main() -> None:',
        ...callLines.map((line) => `${pythonIndent}${line}`),
        '',
        '',
        'asyncio.run(main())',
      ]),
      'Functionality between the synchronous and asynchronous clients is otherwise identical.',
      '### With aiohttp',
      'By default, the async client uses `httpx` for HTTP requests. However, for improved concurrency performance you may also use `aiohttp` as the HTTP backend.',
      'You can enable this by installing `aiohttp`:',
      snippet.fenceAs('sh', [
        '# install from PyPI',
        `pip install ${snippet.toDistributionName(context)}[aiohttp]`,
      ]),
      'Then you can enable it by instantiating the client with `http_client=DefaultAioHttpClient()`:',
      snippet.fence([
        ...importOs,
        'import asyncio',
        `from ${packageName} import DefaultAioHttpClient`,
        `from ${packageName} import ${asyncName}`,
        '',
        '',
        'async def main() -> None:',
        ...this.buildAiohttpClientLines(context, asyncName).map((line) => `${pythonIndent}${line}`),
        ...callLines.map((line) => `${pythonIndent}${pythonIndent}${line}`),
        '',
        '',
        'asyncio.run(main())',
      ]),
    ].join('\n\n');
  }

  /**
   * Writes the types section (`O README.md:99-106@b90fe1f`).
   */
  buildUsingTypes(): string {
    return [
      '## Using types',
      'Nested request parameters are [TypedDicts](https://docs.python.org/3/library/typing.html#typing.TypedDict). Responses are [Pydantic models](https://docs.pydantic.dev) which also provide helper methods for things like:',
      [
        '- Serializing back into JSON, `model.to_json()`',
        '- Converting to a dictionary, `model.to_dict()`',
      ].join('\n'),
      'Typed requests and responses provide autocomplete and documentation within your editor. If you would like to see type errors in VS Code to help catch bugs earlier, set `python.analysis.typeCheckingMode` to `basic`.',
    ].join('\n\n');
  }

  /**
   * Writes the `async with` head of the aiohttp example (`O README.md:81-85@b90fe1f`): the required
   * options, then the client.
   *
   * @param context - the section context.
   * @param asyncName - the async client's class name.
   */
  private buildAiohttpClientLines(context: IReadmeSectionContext, asyncName: string): string[] {
    const { model } = context;
    const options = this.pythonReadmeSnippetService
      .listRequiredOptions(model)
      .map(
        ({ name, valueSource, comment }) =>
          `${pythonIndent}${name}=${valueSource},${comment === null ? '' : `  # ${comment}`}`,
      );
    return [
      `async with ${asyncName}(`,
      ...options,
      `${pythonIndent}http_client=DefaultAioHttpClient(),`,
      `) as ${model.readme.clientVariableName}:`,
    ];
  }

  /**
   * Writes the advice to keep the key in a `.env` file (`O README.md:36-39@b90fe1f`).
   *
   * @param context - the section context.
   * @returns the paragraph, or none when no required option is read from the environment.
   */
  private buildEnvironmentAdvice(context: IReadmeSectionContext): string[] {
    const { model } = context;
    const option = model.client.options.find(
      ({ isRequired, environmentVariable }) => isRequired && environmentVariable !== null,
    );
    if (option === undefined || option.environmentVariable === null) {
      return [];
    }
    const name = this.languageProfile.toClientOptionName(option.name, model.casing);
    const words = this.languageProfile.toTitleWords(option.name, model.casing);
    return [
      [
        `While you can provide an \`${name}\` keyword argument,`,
        'we recommend using [python-dotenv](https://pypi.org/project/python-dotenv/)',
        `to add \`${option.environmentVariable}="My ${words}"\` to your \`.env\` file`,
        `so that your ${words} is not stored in source control.`,
      ].join('\n'),
    ];
  }
}
