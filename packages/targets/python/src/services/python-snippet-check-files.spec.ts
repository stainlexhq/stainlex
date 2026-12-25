import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { ICheckConfigContext } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createPythonModule } from '../python.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { pythonWriter, codeSnippetService } = createPythonModule(new ModelNamingService());
const context: ICheckConfigContext = {
  sdkPath: '/work/sdk',
  configDirectory: '/work/check',
  resolvePackageDirectory: (packageName) => `/work/modules/${packageName}`,
};
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['python']);
});

describe('the Python snippet check files (F36, M8 task 717)', () => {
  it('writes one unit per method, named by its resource, method and snippet', () => {
    const files = pythonWriter.buildSnippetCheckFiles(model, context);

    expect(files.map(({ path }) => path).filter((path) => path.startsWith('snippets/'))).toEqual([
      'snippets/accounts.retrieve.default.py',
      'snippets/accounts.create.default.py',
      'snippets/accounts.list.default.py',
      'snippets/accounts.tags.default.py',
      'snippets/messages.create.default.py',
    ]);
    expect(files.map(({ path }) => path)).toEqual(expect.arrayContaining(['pyrightconfig.json']));
  });

  it('writes each unit as the snippet the renderer writes, with one final line feed', () => {
    const files = pythonWriter.buildSnippetCheckFiles(model, context);
    const unit = files.find(({ path }) => path === 'snippets/accounts.create.default.py');

    expect(unit?.content).toBe(
      `${
        codeSnippetService.renderMethodSnippets(model, {
          resourcePath: ['accounts'],
          method:
            model.resources[0]?.methods.find(({ name }) => name === 'create') ??
            model.client.methods[0],
        })?.defaultSnippet
      }
`,
    );
  });

  it('points pyright at the src of the SDK, held outside the SDK', () => {
    const config = pythonWriter
      .buildSnippetCheckFiles(model, context)
      .find(({ path }) => path === 'pyrightconfig.json');

    expect(JSON.parse(config?.content ?? '{}')).toEqual({
      include: ['snippets'],
      extraPaths: [join('/work/sdk', 'src')],
    });
  });

  it('writes no unit for a hand-written snippet, which is the text of the customer and never fails a build (R36)', () => {
    const handWrittenModel: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'retrieve'
            ? { ...method, snippets: [{ target: 'python', code: 'this does not compile' }] }
            : method,
        ),
      })),
    };

    const paths = pythonWriter
      .buildSnippetCheckFiles(handWrittenModel, context)
      .map(({ path }) => path);

    expect(paths).not.toContain('snippets/accounts.retrieve.default.py');
    expect(paths.filter((path) => path.startsWith('snippets/'))).toHaveLength(4);
  });

  it('declares the command that compiles the units', () => {
    expect(pythonWriter.snippetCheckCommand?.args).toEqual(['-p', 'pyrightconfig.json']);
  });

  it('writes the same files on a second run (P3)', () => {
    expect(pythonWriter.buildSnippetCheckFiles(model, context)).toEqual(
      pythonWriter.buildSnippetCheckFiles(model, context),
    );
  });
});
