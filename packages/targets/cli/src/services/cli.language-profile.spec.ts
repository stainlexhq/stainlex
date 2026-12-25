import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import {
  ArtefactKind,
  type ICodeSnippetSet,
  createCodeSnippetService,
  WireNameTestValueTypeReader,
} from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildCliReadme } from '../../test/cli-readme.js';
import { buildCommandsModel } from '../../test/commands-cli.js';
import { createCliModule } from '../cli.module.js';

const { languageProfile } = createCliModule(new ModelNamingService()).cliWriter;

describe('CliLanguageProfile (M10 task 811)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildCommandsModel(GoSurface.v2);
  });

  /** The README of a model. */
  const buildReadme = (readmeModel: ISdkModel): string =>
    buildCliReadme(languageProfile, readmeModel);

  /** The snippets of one method of a top-level resource. */
  function renderSnippet(resourceName: string, methodName: string): ICodeSnippetSet | null {
    const method = model.resources
      .find(({ name }) => name === resourceName)
      ?.methods.find(({ name }) => name === methodName);
    if (method === undefined) {
      throw new Error(`the fixture has no ${resourceName}.${methodName}`);
    }
    return createCodeSnippetService(
      languageProfile,
      (snippetModel) => new WireNameTestValueTypeReader(snippetModel),
    ).renderMethodSnippets(model, { method, resourcePath: [resourceName] });
  }

  it('writes the README', () => {
    expect(buildReadme(model)).toMatchSnapshot();
  });

  it('lists every read_env variable', () => {
    const variables = model.client.options.flatMap(
      ({ environmentVariable }) => environmentVariable ?? [],
    );

    expect(variables).not.toHaveLength(0);
    for (const variable of variables) {
      expect(buildReadme(model)).toContain(`| \`${variable}\` |`);
    }
  });

  it('writes the attribution line only when the config keeps it', () => {
    const withAttribution = (includeAttribution: boolean): string =>
      buildReadme({ ...model, readme: { ...model.readme, includeAttribution } });

    expect(withAttribution(true).split('\n').length).toBeGreaterThan(
      withAttribution(false).split('\n').length,
    );
  });

  it('keeps spec and config text from breaking its Markdown', () => {
    const [example] = model.readmeExamples;
    const value = 'one\n```\n# two';
    const breaking = {
      ...model,
      docsUrl: 'https://docs.example/a_(b)<c>',
      client: {
        ...model.client,
        options: model.client.options.map((option) => ({
          ...option,
          description: 'Your <token> | `x` [here](https://a.example) \\',
        })),
      },
      readmeExamples: [
        {
          ...example,
          resourcePath: ['orders'],
          methodName: 'create',
          params: { name: value, address: { city: 'c' } },
        },
      ],
    } as ISdkModel;
    const readme = buildReadme(breaking);

    expect(readme).toContain('](<https://docs.example/a_(b)%3Cc%3E>)');
    expect(readme).toContain('Your \\<token> \\| \\`x\\` \\[here](https://a.example) \\\\');
    expect(readme).toMatch(/````sh\n(?:(?!````)[\s\S])*# two[^\n]*\n````\n/u);
  });

  it('shows Homebrew first when the CLI is published to a tap', () => {
    if (model.cliTarget === null) {
      throw new Error('the fixture has no targets.cli');
    }
    const cliTarget = { ...model.cliTarget, homebrewTapRepo: 'acme/homebrew-tools' };

    expect(buildReadme(model)).not.toContain('brew install');
    expect(buildReadme({ ...model, cliTarget })).toContain('brew install acme/tools/acme');
  });

  it('writes a contributing guide of its own, and has no api.md to miss', () => {
    expect(languageProfile.renderContributingGuide?.(model)).toMatchSnapshot();
    expect(languageProfile.artefactSupport.writtenArtefacts).not.toContain(ArtefactKind.apiMd);
    expect(languageProfile.artefactSupport.inapplicableArtefacts).toEqual([ArtefactKind.apiMd]);
  });

  it('gives every required parameter in a snippet: an object, a list, a file', () => {
    expect(renderSnippet('orders', 'create')?.defaultSnippet).toBe(
      `acme orders create --address '{"city": "city"}' --name name`,
    );
    expect(renderSnippet('orders', 'search')?.defaultSnippet).toBe(
      'acme orders search --q q --size 0 --states states',
    );
    expect(renderSnippet('orders', 'set_labels')?.defaultSnippet).toBe(
      `acme orders set-labels --order-id order_id --labels '{"text": "text"}'`,
    );
    expect(renderSnippet('files', 'upload_raw')?.defaultSnippet).toBe(
      'acme files upload-raw --body path/to/file',
    );
  });

  it('says which required value a README example leaves out, and writes no snippet', () => {
    const [example] = model.readmeExamples;
    const gapped = {
      ...model,
      readmeExamples: [
        { ...example, resourcePath: ['orders'], methodName: 'create', params: { name: 'n' } },
      ],
    } as ISdkModel;
    const method = model.resources[0]?.methods.find(({ name }) => name === 'create');
    if (method === undefined) {
      throw new Error('the fixture has no orders.create');
    }
    const snippets = createCodeSnippetService(
      languageProfile,
      (snippetModel) => new WireNameTestValueTypeReader(snippetModel),
    ).renderMethodSnippets(gapped, { method, resourcePath: ['orders'] });

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings).toMatchObject([
      {
        code: 'Test/ValueOmitted',
        description:
          'command orders create: the snippet is not written, because address is a required value the README example does not give',
      },
    ]);
  });
});
