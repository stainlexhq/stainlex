import { fileURLToPath } from 'node:url';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import type { ICodeSnippetSet } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { createTypescriptModule } from '../typescript.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { codeSnippetService } = createTypescriptModule(new ModelNamingService());
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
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

describe('the TypeScript snippets (M8 task 715)', () => {
  it('writes a whole program per method: a list, a create with a body, a page and a stream', () => {
    expect(renderEveryMethod()).toMatchSnapshot();
  });

  it('passes {} for a required body whose fields are all optional, as the signature takes it', () => {
    expect(renderEveryMethod()['orders.place']?.defaultSnippet).toContain(
      'client.orders.place({})',
    );
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderEveryMethod()).toEqual(renderEveryMethod());
  });
});
