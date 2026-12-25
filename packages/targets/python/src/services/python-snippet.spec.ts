import { fileURLToPath } from 'node:url';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import type { ICodeSnippetSet } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createPythonModule } from '../python.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { codeSnippetService } = createPythonModule(new ModelNamingService());
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['python']);
});

/** Renders every method's snippets, keyed by its dotted path. */
function renderEveryMethod(): Record<string, ICodeSnippetSet | null> {
  return Object.fromEntries(
    model.resources.flatMap((resource) =>
      resource.methods.map((method) => [
        `${resource.name}.${method.name}`,
        codeSnippetService.renderMethodSnippets(model, { resourcePath: [resource.name], method }),
      ]),
    ),
  );
}

describe('the Python snippets (M8 task 715)', () => {
  it('writes a whole program per method: a list, a create with a body, a page and a stream', () => {
    expect(renderEveryMethod()).toMatchSnapshot();
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderEveryMethod()).toEqual(renderEveryMethod());
  });
});
