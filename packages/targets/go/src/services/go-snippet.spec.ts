import { fileURLToPath } from 'node:url';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import type { ICodeSnippetSet } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { codeSnippetService } = createGoModule(new ModelNamingService());
const readmeTargetsDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/readme-targets/', import.meta.url),
);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go']);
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

describe('the Go snippets (M8 task 715)', () => {
  it('writes a whole program per method: a list, a create with a body, a page and a stream', () => {
    expect(renderEveryMethod()).toMatchSnapshot();
  });

  it('raises Test/ValueOmitted for a value the Go call cannot write, never a bare null', async () => {
    const readmeModel = await buildFixtureModel(readmeTargetsDirectory, ['go']);
    const cards = readmeModel.resources.find(({ name }) => name === 'cards');
    const replace = cards?.methods.find(({ name }) => name === 'replace');
    if (replace === undefined) {
      throw new Error('no method cards.replace');
    }
    const snippets = codeSnippetService.renderMethodSnippets(readmeModel, {
      resourcePath: ['cards'],
      method: replace,
    });

    expect(snippets?.defaultSnippet).toBeNull();
    expect(snippets?.warnings.map(({ code }) => code)).toContain('Test/ValueOmitted');
    expect(snippets?.warnings.map(({ description }) => description).join('\n')).toContain(
      'method cards.replace: the snippet is not written, because card is',
    );
  });

  it('imports the option package only when the client is constructed with an option (R-E)', () => {
    const orders = model.resources.find(({ name }) => name === 'orders');
    const programsOf = (sdkModel: ISdkModel): string[] =>
      (orders?.methods ?? []).flatMap(
        (method) =>
          codeSnippetService.renderMethodSnippets(sdkModel, { resourcePath: ['orders'], method })
            ?.defaultSnippet ?? [],
      );
    const withoutOptions = programsOf({ ...model, client: { ...model.client, options: [] } });

    expect(withoutOptions.length).toBeGreaterThan(0);
    for (const program of withoutOptions) {
      expect(program).toContain('.NewClient()');
      expect(program).not.toContain('/option"');
    }
    expect(programsOf(model).every((program) => program.includes('/option"'))).toBe(true);
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderEveryMethod()).toEqual(renderEveryMethod());
  });
});
