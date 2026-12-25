import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModelNamingService, type ISdkModel } from '@stainlex/sdk-model';
import {
  createCodeSnippetService,
  type ICodeSnippetSet,
  UnwritableSdkModelException,
  WireNameTestValueTypeReader,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { createCliModule } from '../cli.module.js';

/** The snippet fixture (M8 task 715), which the CLI is added to beside its Go SDK. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/snippets/', import.meta.url),
);
const { cliWriter } = createCliModule(new ModelNamingService());
const codeSnippetService = createCodeSnippetService(
  cliWriter.languageProfile,
  (model) => new WireNameTestValueTypeReader(model),
);
const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-snippet-'));
let model: ISdkModel;

beforeAll(async () => {
  cpSync(fixtureDirectory, temporaryRoot, { recursive: true });
  const configPath = join(temporaryRoot, 'stainless.yml');
  writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}  cli: { binary_name: acme }\n`);
  model = await buildFixtureModel(temporaryRoot, ['go', 'cli']);
});

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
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

describe('the CLI snippets (M8 task 713)', () => {
  it('writes one command line per method: binary, resource, method, then a flag per scalar', () => {
    expect(renderEveryMethod()).toMatchSnapshot();
  });

  it('writes the README example’s values as flags', () => {
    expect(renderEveryMethod()['accounts.retrieve']?.defaultSnippet).toBe(
      'acme accounts retrieve --account-id acc_123',
    );
  });

  it('quotes a value a shell would split', () => {
    expect(cliWriter.languageProfile.toScalarLiteral("it's here")).toBe(`'it'\\''s here'`);
    expect(cliWriter.languageProfile.toScalarLiteral('acc_123')).toBe('acc_123');
  });

  it('refuses a snippet for a model without targets.cli rather than invent a binary name', () => {
    const [accounts] = model.resources;
    const [method] = accounts?.methods ?? [];
    if (accounts === undefined || method === undefined) {
      throw new Error('the snippet fixture has no accounts method');
    }
    expect(() =>
      codeSnippetService.renderMethodSnippets(
        { ...model, cliTarget: null },
        { resourcePath: [accounts.name], method },
      ),
    ).toThrow(UnwritableSdkModelException);
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderEveryMethod()).toEqual(renderEveryMethod());
  });
});
