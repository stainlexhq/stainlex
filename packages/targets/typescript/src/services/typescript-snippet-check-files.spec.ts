import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { createTypescriptModule } from '../typescript.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { typeScriptWriter, codeSnippetService } = createTypescriptModule(new ModelNamingService());
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
});

describe('the TypeScript snippet check files (F36, M8 task 717)', () => {
  it('writes one unit per method, named by its resource, method and snippet', () => {
    const files = typeScriptWriter.buildSnippetCheckFiles(model);

    expect(
      files
        .map(({ path }) => path)
        .filter((path) => path.startsWith('snippets/'))
        .slice(0, 5),
    ).toEqual([
      'snippets/accounts.retrieve.default.ts',
      'snippets/accounts.create.default.ts',
      'snippets/accounts.list.default.ts',
      'snippets/accounts.tags.default.ts',
      'snippets/messages.create.default.ts',
    ]);
    expect(files.map(({ path }) => path)).toEqual(
      expect.arrayContaining(['tsconfig.snippets.json']),
    );
  });

  it('writes each unit as the snippet the renderer writes, with one final line feed', () => {
    const create = model.resources[0]?.methods.find(({ name }) => name === 'create');
    if (create === undefined) {
      throw new Error('no method accounts.create');
    }
    const rendered = codeSnippetService.renderMethodSnippets(model, {
      resourcePath: ['accounts'],
      method: create,
    });
    const unit = typeScriptWriter
      .buildSnippetCheckFiles(model)
      .find(({ path }) => path === 'snippets/accounts.create.default.ts');

    expect(unit?.content).toBe(`${rendered?.defaultSnippet}\n`);
  });

  it('writes no unit for a hand-written snippet, which is the text of the customer and never fails a build (R36)', () => {
    const handWrittenModel: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'retrieve'
            ? { ...method, snippets: [{ target: 'typescript', code: 'this does not compile' }] }
            : method,
        ),
      })),
    };

    const allUnitCount = typeScriptWriter
      .buildSnippetCheckFiles(model)
      .filter(({ path }) => path.startsWith('snippets/')).length;
    const paths = typeScriptWriter.buildSnippetCheckFiles(handWrittenModel).map(({ path }) => path);

    expect(paths).not.toContain('snippets/accounts.retrieve.default.ts');
    expect(paths.filter((path) => path.startsWith('snippets/'))).toHaveLength(allUnitCount - 1);
  });

  it('declares the command that compiles the units', () => {
    expect(typeScriptWriter.snippetCheckCommand.args).toEqual([
      '--noEmit',
      '--pretty',
      'false',
      '-p',
      'tsconfig.snippets.json',
    ]);
  });

  it('writes the same files on a second run (P3)', () => {
    expect(typeScriptWriter.buildSnippetCheckFiles(model)).toEqual(
      typeScriptWriter.buildSnippetCheckFiles(model),
    );
  });
});
