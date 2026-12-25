import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { ICheckConfigContext } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { goWriter, codeSnippetService } = createGoModule(new ModelNamingService());
const context: ICheckConfigContext = {
  sdkPath: '/work/sdk',
  configDirectory: '/work/check',
  resolvePackageDirectory: (packageName) => `/work/modules/${packageName}`,
  resolveDependencyOutputPath: (target) => `/work/outputs/${target}`,
};
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go']);
});

describe('the Go snippet check files (F36, M8 task 717)', () => {
  it('writes one unit per method, named by its resource, method and snippet', () => {
    const files = goWriter.buildSnippetCheckFiles(model, context);

    expect(
      files
        .map(({ path }) => path)
        .filter((path) => path.startsWith('snippets/'))
        .slice(0, 5),
    ).toEqual([
      'snippets/accounts.retrieve.default/main.go',
      'snippets/accounts.create.default/main.go',
      'snippets/accounts.list.default/main.go',
      'snippets/accounts.tags.default/main.go',
      'snippets/messages.create.default/main.go',
    ]);
    expect(files.map(({ path }) => path)).toEqual(expect.arrayContaining(['go.mod', 'go.work']));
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
    const unit = goWriter
      .buildSnippetCheckFiles(model, context)
      .find(({ path }) => path === 'snippets/accounts.create.default/main.go');

    expect(unit?.content).toBe(`${rendered?.defaultSnippet}\n`);
  });

  it('joins the units to the SDK in a check-only go.work', () => {
    const goWork = goWriter
      .buildSnippetCheckFiles(model, context)
      .find(({ path }) => path === 'go.work');

    expect(goWork?.content).toMatch(/^go [\d.]+\n\nuse \(\n\t"\/work\/sdk"\n\t\.\n\)\n$/);
  });

  it('writes no unit for a hand-written snippet, which is the text of the customer and never fails a build (R36)', () => {
    const handWrittenModel: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'retrieve'
            ? { ...method, snippets: [{ target: 'go', code: 'this does not compile' }] }
            : method,
        ),
      })),
    };

    const allUnitCount = goWriter
      .buildSnippetCheckFiles(model, context)
      .filter(({ path }) => path.startsWith('snippets/')).length;
    const paths = goWriter
      .buildSnippetCheckFiles(handWrittenModel, context)
      .map(({ path }) => path);

    expect(paths).not.toContain('snippets/accounts.retrieve.default/main.go');
    expect(paths.filter((path) => path.startsWith('snippets/'))).toHaveLength(allUnitCount - 1);
  });

  it('declares the command that compiles the units', () => {
    expect(goWriter.snippetCheckCommand?.args).toEqual(['vet', './snippets/...']);
    expect(goWriter.snippetCheckCommand?.env).toContainEqual({ name: 'GOWORK', value: '' });
  });

  it('writes the same files on a second run (P3)', () => {
    expect(goWriter.buildSnippetCheckFiles(model, context)).toEqual(
      goWriter.buildSnippetCheckFiles(model, context),
    );
  });
});
