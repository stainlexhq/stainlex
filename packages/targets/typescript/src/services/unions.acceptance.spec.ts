import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-unions-'));

/** One build of a union fixture: what the writer cannot write, and what it wrote. */
interface IUnionBuild {
  /** The kinds of shape the writer listed as unwritable. */
  unwritableKinds: readonly string[];
  /** The written files. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds a fixture directory's spec with one of its configs into the SDK model.
 *
 * @param directory - the fixture directory under `test/fixtures/sdk-model/`.
 * @param specName - the spec's file name.
 * @param configName - the config's file name.
 * @returns the SDK model.
 */
async function buildFixtureModel(
  directory: string,
  specName: string,
  configName: string,
): Promise<ISdkModel> {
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
  return sdkModelBuilderService.build(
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
}

/**
 * Builds a fixture directory's spec with one of its configs and writes its TypeScript SDK.
 *
 * @param directory - the fixture directory under `test/fixtures/sdk-model/`.
 * @param specName - the spec's file name.
 * @param configName - the config's file name.
 * @returns the unwritable shapes' kinds and the written files.
 */
async function buildUnionFixture(
  directory: string,
  specName: string,
  configName: string,
): Promise<IUnionBuild> {
  const model = await buildFixtureModel(directory, specName, configName);
  return {
    unwritableKinds: typeScriptWriter.findUnwritableShapes(model).map(({ kind }) => kind),
    files: await typeScriptWriter.write(model, context),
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

describe('unions, written (F21, F7)', () => {
  it('a discriminated union writes TextBlock | ToolUseBlock as a type alias, and the SDK compiles', async () => {
    const { unwritableKinds, files } = await buildUnionFixture(
      'unions',
      'openapi.yml',
      'stainless.yml',
    );
    const messages = readWritten(files, 'src/resources/messages.ts');

    expect(unwritableKinds).toEqual([]);
    expect(messages).toContain('export type ContentBlock = TextBlock | ToolUseBlock;');
    expect(messages).toContain('content: ContentBlock;');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it("anyOf [string, enum] writes 'claude-a' | 'claude-b' | (string & {}), the string last", async () => {
    const { files } = await buildUnionFixture('unions', 'openapi.yml', 'stainless.yml');
    const messages = readWritten(files, 'src/resources/messages.ts');

    expect(messages).toContain("model: 'claude-a' | 'claude-b' | (string & {});");
  });

  it('an inline object variant is declared as a namespace member, Message.Card, with type: card', async () => {
    const { files } = await buildUnionFixture('unions', 'openapi.yml', 'stainless.yml');
    const messages = readWritten(files, 'src/resources/messages.ts');

    expect(messages).toContain('payment: Message.Card | Message.Bank;');
    expect(messages).toContain("export interface Card {\n    type: 'card';");
  });

  it('re-cases a variant title CustomerPOBox as the member Address.CustomerPoBox (ruling M8)', async () => {
    const { files } = await buildUnionFixture('unions', 'openapi.yml', 'stainless.yml');
    const messages = readWritten(files, 'src/resources/messages.ts');

    expect(messages).toContain('contact: Address.CustomerPoBox | Address.Business;');
    expect(messages).toContain('export interface CustomerPoBox {');
  });

  it('the union test value is the first variant with its discriminator set', async () => {
    const { files } = await buildUnionFixture('unions', 'openapi.yml', 'stainless.yml');
    const test = readWritten(files, 'tests/api-resources/messages.test.ts');

    expect(test).toContain("content: { text: 'text', type: 'text' }");
    expect(test).toContain("model: 'model'");
  });

  it('a v1 build writes a referenced union as one flat union, and a v2 build writes the same text', async () => {
    const v1 = await buildUnionFixture('normalizer', 'union-openapi.yml', 'union-v1.stainless.yml');
    const v2 = await buildUnionFixture('normalizer', 'union-openapi.yml', 'union-v2.stainless.yml');
    const flat = 'method: Payment.Card | Payment.ApplePay | Payment.GooglePay | Payment.Voucher;';

    expect(readWritten(v1.files, 'src/resources/payments.ts')).toContain(flat);
    expect(readWritten(v2.files, 'src/resources/payments.ts')).toContain(flat);
    expect(compileStrictly(v1.files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('a declared model whose schema is another model writes a type alias of it, and the SDK compiles (UNCONFIRMED)', async () => {
    const { unwritableKinds, files } = await buildUnionFixture(
      'model-aliases',
      'openapi.yml',
      'stainless.yml',
    );
    const cards = readWritten(files, 'src/resources/cards.ts');

    expect(unwritableKinds).toEqual([]);
    // Task ants5 fix round 2: PrimaryCard is a response, not only a property, so it keeps the form
    // before round 5: the declaration carries the null and the response does not double it.
    expect(cards).toContain('export type PrimaryCard = Card | null;');
    expect(cards).toContain('APIPromise<PrimaryCard>');
    // OnlyCard is used in requests only, so its schema names Card's Param form (OD-58).
    expect(cards).toContain('export type OnlyCard = CardParam;');
    expect(compileStrictly(files, temporaryDirectory, 'aliases')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('refuses two declared models whose schemas collapse to each other, a type alias cycle', async () => {
    const model = await buildFixtureModel(
      'model-aliases',
      'cycle-openapi.yml',
      'cycle.stainless.yml',
    );

    expect(
      typeScriptWriter
        .findUnwritableShapes(model)
        .map(({ kind, specPointer, owner }) => ({ kind, specPointer, owner })),
    ).toEqual([
      { kind: 'aliasCycle', specPointer: '/components/schemas/FrontCard', owner: 'F21 (phase 2)' },
      { kind: 'aliasCycle', specPointer: '/components/schemas/BackCard', owner: 'F21 (phase 2)' },
    ]);
  });
});
