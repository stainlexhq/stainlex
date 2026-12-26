import { fileURLToPath } from 'node:url';

import {
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createCodeSnippetService, createHttpSnippetService } from '../code-snippet.module.js';
import { testValueOmittedCode } from '../constants/test-value-omitted-code.constant.js';
import type { ICodeSnippetSet } from '../interfaces/i-code-snippet-set.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import { createStubLanguageProfile } from './language-profile.spec-support.js';
import { PlainTestValueTypeReader } from './test-value-deriver.spec-support.js';

const readmeDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/readme/', import.meta.url),
);
const snippetsDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets/', import.meta.url),
);
const codeSnippetService = createCodeSnippetService(
  createStubLanguageProfile('stub'),
  (model) =>
    new PlainTestValueTypeReader(
      new Map(model.models.map((definition) => [definition.name, definition])),
    ),
);
let readmeModel: ISdkModel;
let snippetsModel: ISdkModel;

beforeAll(async () => {
  [readmeModel, snippetsModel] = await Promise.all([
    buildFixtureModel(readmeDirectory, ['typescript']),
    buildFixtureModel(snippetsDirectory, ['typescript']),
  ]);
});

/** Finds a top-level resource's method, with its path. */
function locate(
  model: ISdkModel,
  resourceName: string,
  methodName: string,
): ILocatedResourceMethod {
  const resource = model.resources.find(({ name }) => name === resourceName);
  const method = resource?.methods.find(({ name }) => name === methodName);
  if (method === undefined) {
    throw new Error(`no method ${resourceName}.${methodName}`);
  }
  return { resourcePath: [resourceName], method };
}

/** Gives a model one method replaced, so a spec can change what the fixture says of it. */
function withMethod(
  model: ISdkModel,
  located: ILocatedResourceMethod,
  method: IMethodModel,
): ISdkModel {
  const replace = (resource: IResourceModel): IResourceModel =>
    resource.name === located.resourcePath[0]
      ? {
          ...resource,
          methods: resource.methods.map((candidate) =>
            candidate === located.method ? method : candidate,
          ),
        }
      : resource;
  return { ...model, resources: model.resources.map(replace) };
}

/** The streamed method with its discriminator required, and a README example that leaves it out. */
function withRequiredDiscriminator(): [ISdkModel, ILocatedResourceMethod] {
  const located = locate(snippetsModel, 'messages', 'create');
  const [example] = snippetsModel.readmeExamples;
  if (example === undefined) {
    throw new Error('the snippets fixture has no README example');
  }
  const method = {
    ...located.method,
    parameters: located.method.parameters.map((parameter) =>
      parameter.wireName === 'stream' ? { ...parameter, isRequired: true } : parameter,
    ),
  };
  const readmeExamples = [
    { ...example, resourcePath: ['messages'], methodName: 'create', params: { model: 'claude' } },
  ];
  return [
    { ...withMethod(snippetsModel, located, method), readmeExamples },
    { ...located, method },
  ];
}

/** A type no value satisfies. */
const emptyUnion: TypeReference = {
  kind: TypeReferenceKind.union,
  variants: [],
  discriminatorProperty: null,
  isExclusive: true,
  isNullable: false,
  namingOverrides: [],
};

describe('CodeSnippetService', () => {
  it('uses the README example values when the method has one', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      readmeModel,
      locate(readmeModel, 'cards', 'replace'),
    );

    expect(snippets).toEqual({
      language: 'stub',
      defaultSnippet: 'client = Acme\nclient.cards.replace(c1, { label: Gold })',
      customSnippets: [],
      warnings: [],
    });
  });

  it('derives required values when it has none', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      snippetsModel,
      locate(snippetsModel, 'accounts', 'create'),
    );

    expect(snippets?.defaultSnippet).toBe('client = Acme\nclient.accounts.create(name)');
    expect(snippets?.warnings).toEqual([]);
  });

  it('derives an optional body sent as a positional argument, which the call cannot leave out', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      snippetsModel,
      locate(snippetsModel, 'orders', 'import_all'),
    );

    expect(snippets?.defaultSnippet).toBe('client = Acme\nclient.orders.import_all([{ id: id }])');
    expect(snippets?.warnings).toEqual([]);
  });

  it("keeps a path parameter's value out of the optional body field of the same wire name", () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      snippetsModel,
      locate(snippetsModel, 'orders', 'update'),
    );

    expect(snippets?.defaultSnippet).toContain('client.orders.update(0, [photoUrls])');
  });

  it('sends the required fields of a model the body composes', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      snippetsModel,
      locate(snippetsModel, 'orders', 'amend'),
    );

    expect(snippets?.defaultSnippet).toContain('client.orders.amend(id)');
  });

  it('derives that body too when a README example leaves it out, as the SDK model drops the example', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      snippetsModel,
      locate(snippetsModel, 'orders', 'import_all'),
    );

    expect(snippetsModel.readmeExamples.map(({ name }) => name)).toEqual(['default']);
    expect(snippets?.defaultSnippet).toContain('client.orders.import_all([{ id: id }])');
    expect(snippets?.warnings).toEqual([]);
  });

  it('warns, never throws, when that optional positional body cannot be derived', () => {
    const located = locate(snippetsModel, 'orders', 'import_all');
    const method = {
      ...located.method,
      parameters: located.method.parameters.map((parameter) => ({
        ...parameter,
        type: emptyUnion,
        example: null,
      })),
    };
    const snippets = codeSnippetService.renderMethodSnippets(
      withMethod(snippetsModel, located, method),
      { ...located, method },
    );

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings.map(({ code }) => code)).toEqual([testValueOmittedCode]);
  });

  it('sets a required stream discriminator the README example leaves to it', () => {
    const [model, located] = withRequiredDiscriminator();
    const snippets = codeSnippetService.renderMethodSnippets(model, located);

    expect(snippets?.defaultSnippet).toContain('client.messages.create(claude, true)');
    expect(snippets?.warnings).toEqual([]);
  });

  it('sets it in the curl snippet too, which has no finding to say it was dropped', () => {
    const [model, located] = withRequiredDiscriminator();

    expect(createHttpSnippetService().renderCurl(model, located)).toContain('"stream": true');
  });

  it('writes nothing for document: false', () => {
    const located = locate(snippetsModel, 'accounts', 'create');
    const method = { ...located.method, isDocumented: false };

    expect(
      codeSnippetService.renderMethodSnippets(withMethod(snippetsModel, located, method), {
        ...located,
        method,
      }),
    ).toBeNull();
  });

  it('keeps an x-stainless-snippets entry for the language verbatim', () => {
    const located = locate(snippetsModel, 'accounts', 'create');
    const method = {
      ...located.method,
      snippets: [{ target: 'stub', code: 'hand-written\n  as given' }],
    };

    expect(
      codeSnippetService.renderMethodSnippets(snippetsModel, { ...located, method })
        ?.defaultSnippet,
    ).toBe('hand-written\n  as given');
  });

  it("reads node, the key of Stainless's own example, as typescript, whose own key wins", () => {
    const located = locate(snippetsModel, 'accounts', 'create');
    const typescriptSnippetService = createCodeSnippetService(
      createStubLanguageProfile('typescript'),
      () => new PlainTestValueTypeReader(new Map()),
    );
    const node = { target: 'node', code: '// node mine' };
    const typescript = { target: 'typescript', code: '// typescript mine' };
    const render = (snippets: IMethodModel['snippets']): ICodeSnippetSet | null =>
      typescriptSnippetService.renderMethodSnippets(snippetsModel, {
        ...located,
        method: {
          ...located.method,
          snippets,
          examples: [{ title: 'Mine', requests: snippets, response: null }],
        },
      });

    expect(render([node])).toMatchObject({
      defaultSnippet: node.code,
      customSnippets: [{ name: 'Mine', content: node.code }],
    });
    expect(render([node, typescript])).toMatchObject({
      defaultSnippet: typescript.code,
      customSnippets: [{ name: 'Mine', content: typescript.code }],
    });
  });

  it('raises Test/ValueOmitted with detail when a required value cannot be derived', () => {
    const located = locate(snippetsModel, 'accounts', 'create');
    const method = {
      ...located.method,
      parameters: located.method.parameters.map((parameter) =>
        parameter.wireName === 'name'
          ? { ...parameter, type: emptyUnion, example: null }
          : parameter,
      ),
    };
    const snippets = codeSnippetService.renderMethodSnippets(
      withMethod(snippetsModel, located, method),
      { ...located, method },
    );

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings).toEqual([
      {
        code: testValueOmittedCode,
        specPointer: expect.any(String) as string,
        description:
          'method accounts.create: the snippet is not written, because name is a type with no finite value',
        cause: 'a required value is a type with no finite value',
      },
    ]);
  });

  it('blocks a README example whose file the snippet cannot write', () => {
    const snippets = codeSnippetService.renderMethodSnippets(
      readmeModel,
      locate(readmeModel, 'files', 'upload'),
    );

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings).toEqual([
      {
        code: testValueOmittedCode,
        specPointer: expect.any(String) as string,
        description:
          'method files.upload: the snippet is not written, because file is a file, which a generated snippet has no form for',
        cause: 'a required value is a file, which a generated snippet has no form for',
      },
    ]);
  });

  it('writes no file for a derived upload either', () => {
    const model = { ...readmeModel, readmeExamples: [] };
    const snippets = codeSnippetService.renderMethodSnippets(
      model,
      locate(model, 'files', 'upload'),
    );

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings).toEqual([
      {
        code: testValueOmittedCode,
        specPointer: expect.any(String) as string,
        description:
          'method files.upload: the snippet is not written, because file is a file, which a generated snippet has no form for',
        cause: 'a required value is a file, which a generated snippet has no form for',
      },
    ]);
  });
});
