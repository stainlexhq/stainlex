import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureRoot = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/', import.meta.url),
);
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-params-models-'));

/** One build of the params-models fixture: what the writer cannot write, and what it wrote. */
interface IParamsBuild {
  /** The shapes the writer listed as unwritable. */
  unwritableShapes: readonly IUnwritableShape[];
  /** The written files; none when a shape is unwritable, because core writes no such target. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the params-models fixture with one of its configs and writes its TypeScript SDK.
 *
 * @param configName - the config's file name.
 * @returns the unwritable shapes and the written files.
 */
async function buildParamsFixture(configName = 'stainless.yml'): Promise<IParamsBuild> {
  const directory = 'params-models';
  const specName = 'openapi.yml';
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureRoot, directory, configName),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, directory, specName)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the ${directory} fixture did not load`);
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
  const unwritableShapes = typeScriptWriter.findUnwritableShapes(model);
  return {
    unwritableShapes,
    files: unwritableShapes.length === 0 ? await typeScriptWriter.write(model, context) : [],
  };
}

/** Reads one written file, failing the test when it is missing. */
function readWritten(files: readonly IOutputFile[], path: string): string {
  const found = files.find((file) => file.path === path);
  if (found === undefined) {
    throw new Error(`nothing was written at ${path}`);
  }
  return found.content;
}

describe('param_model: a params model in every request position (F7, F21)', () => {
  it('lists nothing for a model with a param_model, and writes both models', async () => {
    const { unwritableShapes, files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(unwritableShapes).toEqual([]);
    expect(cards).toContain('export interface Card {');
    expect(cards).toContain('export interface CardParam {');
  });

  it('takes CardParam in create and returns Card, with a nested request use CardParam too', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'create(body: CardCreateParams, options?: RequestOptions): APIPromise<Card> {',
    );
    expect(cards).toContain(
      'export interface CardCreateParams {\n  card: CardParam;\n\n  cards?: Array<CardParam>;\n\n  extras?: CardCreateParams.Extras;\n}',
    );
    // UNCONFIRMED (D38): a property typed by a `$ref` carries the referenced model's description, so
    // the swapped `CardParam` is documented with Card's; whether Stainless does the same is unknown.
    expect(cards).toContain(
      'export namespace CardCreateParams {\n  export interface Extras {\n    /**\n     * A payment card, as a response returns it.\n     */\n    owner?: CardParam;\n  }\n}',
    );
  });

  it('keeps Card in every response and in the model itself, and keeps the descriptions', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'retrieve(cardID: string, options?: RequestOptions): APIPromise<Card> {',
    );
    expect(cards).toContain(
      'export interface Card {\n  id: string;\n\n  /**\n   * The card number.\n   */\n  number: string;\n\n  holder?: Person;\n}',
    );
    expect(cards).toContain('A payment card, as a request sends it.');
    expect(cards).toContain('/**\n   * The card token.\n   */\n  token: string;');
  });

  it('keeps the fields of a params model as the spec authors them: holder is Person, not PersonParam', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    // UNCONFIRMED (D38, Q31): whether Stainless maps a params model's own fields; pinned so a change
    // of ruling shows as a diff.
    expect(cards).toContain(
      'export interface CardParam {\n  /**\n   * The card token.\n   */\n  token: string;\n\n  holder?: Person;\n\n  label?: string;\n}',
    );
  });

  it('extends CardParam, not Card, for a body that composes Card, and requires its token', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'export interface CardRenameParams extends CardParam {\n  nickname?: string;\n}',
    );
    expect(cards).toContain('body: CardRenameParams,');
  });

  it('leaves the params argument optional when the params model has no required field', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(cards).toContain(
      'export interface CardAddTagParams extends TagParam {\n  note?: string;\n}',
    );
    expect(cards).toContain('body: CardAddTagParams | null | undefined = {},');
  });

  it('sends the params model required fields in the generated tests', async () => {
    const { files } = await buildParamsFixture();
    const test = readWritten(files, 'tests/api-resources/cards.test.ts');

    expect(test).toContain("client.cards.create({ card: { token: 'token' } })");
    expect(test).toContain("client.cards.rename('card_id', { token: 'token' })");
    expect(test).toContain("card: { token: 'token', holder: { name: 'name' }, label: 'label' },");
    expect(test).toContain("client.cards.addTag('card_id')");
  });

  it('hypeman-ts-22f83f9d H5: requires the params argument when the spec requires the body, though no field is required', async () => {
    const { files } = await buildParamsFixture();
    const cards = readWritten(files, 'src/resources/cards.ts');
    const test = readWritten(files, 'tests/api-resources/cards.test.ts');

    // hypeman-ts 22f83f9d src/resources/instances/instances.ts:52,177 and grid-js-sdk f876a478
    // src/resources/config.ts:46: a `required: true` body with no required field is a required argument.
    expect(cards).toContain('body: CardFreezeParams,');
    expect(test).toContain("client.cards.freeze('card_id', {})");
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('compiles strictly, with a caller passing params models', async () => {
    const { files } = await buildParamsFixture();
    const usage = {
      path: 'src/usage.ts',
      content: [
        "import Params from './index';",
        '',
        "const client = new Params({ apiKey: 'key' });",
        "void client.cards.create({ card: { token: 'token' }, cards: [{ token: 'other' }] });",
        "void client.cards.rename('card', { token: 'token', nickname: 'nick' });",
        "void client.cards.addTag('card');",
        '',
      ].join('\n'),
    };

    expect(compileStrictly([...files, usage], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('writes a model-typed positional body field as its params model, in the request scope (R34)', async () => {
    const { unwritableShapes, files } = await buildParamsFixture('positional.stainless.yml');
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(unwritableShapes).toEqual([]);
    expect(cards).toContain(
      'create(\n    card: CardParam,\n    body: CardCreateParams | null | undefined = {},\n    options?: RequestOptions,\n  ): APIPromise<Card> {',
    );
    expect(cards).toContain(
      "return this._client.post('/cards', { body: { ...body, card }, ...options, __security: {} });",
    );
    expect(readWritten(files, 'tests/api-resources/cards.test.ts')).toContain(
      "client.cards.create({ token: 'token' })",
    );
    expect(compileStrictly(files, temporaryDirectory, 'params')).toEqual({ status: 0, output: '' });
  });

  it('lists a params model excluded from typescript that a request still uses', async () => {
    const { unwritableShapes } = await buildParamsFixture('excluded.stainless.yml');

    expect(unwritableShapes).toEqual([
      {
        kind: UnwritableShapeKind.excludedModelUsed,
        specPointer: '/components/schemas/CardParam',
        configKeyPath: null,
        owner: 'F21 (phase 2)',
        description:
          'model CardParam: it is excluded from typescript (skip, only or an x-stainless skip) but a written type uses it',
        userPhrase: 'a type uses a model that is excluded from this SDK',
      },
    ]);
  });
});
