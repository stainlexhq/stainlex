import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m1/', import.meta.url),
);
/**
 * The acme config with a model `cards` declared in `accounts`, beside the sub-resource `accounts.cards`
 * whose class is `Cards` (M3 task 223a review I-3).
 */
const clashConfig = `organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }
environments: { production: https://api.acme.example }
client_settings:
  opts:
    api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  accounts:
    models: { cards: BankAccount }
    methods:
      retrieve: get /accounts/{account_id}
    subresources:
      cards:
        methods:
          retrieve: get /cards/{card_id}
targets:
  typescript: { package_name: acme }
`;
/**
 * The acme config with a model `accounts` declared in the resource `accounts`, whose class is
 * `Accounts`: hypeman's `Resources` beside the resource `resources` (H-M7 7).
 */
const ownClassConfig = clashConfig.replace(
  `  accounts:
    models: { cards: BankAccount }`,
  `  accounts:
    models: { accounts: BankAccount }`,
);
/**
 * The acme config with a model `cards` declared in the sub-resource `accounts.cards`, whose class is
 * `Cards`: a nested own-class clash, which no pin shows merged (task 639 TS round 4b, review finding 1).
 */
const nestedOwnClassConfig = clashConfig
  .replace('    models: { cards: BankAccount }\n', '')
  .replace(
    `      cards:
        methods:`,
    `      cards:
        models: { cards: BankAccount }
        methods:`,
  );
/**
 * The acme config with a `$shared` model `cards`, which `accounts.cards` returns from the file that
 * declares its class `Cards`: the Petstore's shared `Order` beside `store.order`, as `init` writes it
 * since task 1366 (gate 1373 failure B).
 */
const sharedClassConfig = clashConfig.replace(
  `  accounts:
    models: { cards: BankAccount }`,
  `  $shared:
    models: { cards: Card }
  accounts:`,
);
const context = { generatorVersion: '0.0.0-test' };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-class-clash-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** One build of the clash fixture: its written files and findings. */
interface IClashBuild {
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
}

/**
 * Builds a clash fixture through the real pipeline and writes its TypeScript SDK.
 *
 * @param configText - the fixture's config; the sub-resource clash by default.
 * @returns the written files and the findings.
 */
async function buildFixture(configText = clashConfig): Promise<IClashBuild> {
  const configPath = join(temporaryDirectory, 'stainless.yml');
  writeFileSync(configPath, configText);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi/models.yaml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the class clash fixture did not load');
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
  return { files: await typeScriptWriter.write(model, context), diagnostics: collector.list() };
}

/**
 * Finds one output file by path.
 *
 * @param files - the writer's output.
 * @param path - the POSIX path to find.
 * @returns the file's content.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('a declared model named like a sub-resource class (F7, M5c task 494)', () => {
  it('takes the Name/Collision fallback, which names the model and the class, instead of failing tsc', async () => {
    const { files, diagnostics } = await buildFixture();

    expect(
      diagnostics
        .filter(({ code }) => code === 'Name/Collision')
        .map(({ severity, message }) => [severity, message]),
    ).toEqual([
      [
        'warning',
        'The model accounts.cards would be named Cards, which is also the class name of a resource under accounts, so it is named Cards2.',
      ],
    ]);
    expect(contentOf(files, 'src/resources/accounts/accounts.ts')).toMatch(
      /export interface Cards2 \{/,
    );
    expect(contentOf(files, 'src/resources/accounts/cards.ts')).toMatch(
      /export class Cards extends/,
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('hypeman-ts-22f83f9d Resources2: a model named like its own resource class keeps its name; the class and the interface merge, and the class is not assigned to the client, as H does', async () => {
    const { files, diagnostics } = await buildFixture(ownClassConfig);

    expect(diagnostics.filter(({ code }) => code === 'Name/Collision')).toEqual([]);
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');
    expect(accountsFile).toMatch(/^export class Accounts extends APIResource \{$/m);
    expect(accountsFile).toMatch(/^export interface Accounts \{$/m);
    const clientFile = contentOf(files, 'src/client.ts');
    expect(clientFile).not.toContain('Acme.Accounts = API.Accounts;');
    expect(clientFile).toContain('export import Accounts = API.Accounts;');
    expect(contentOf(files, 'src/resources/index.ts')).not.toMatch(/\btype Accounts\b/);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('task 639 TS round 4b fix 1: a model named like its own sub-resource class is renamed, so the SDK builds and compiles', async () => {
    const { files, diagnostics } = await buildFixture(nestedOwnClassConfig);

    expect(diagnostics.filter(({ code }) => code === 'Name/Collision')).toHaveLength(1);
    expect(contentOf(files, 'src/resources/accounts/cards.ts')).toMatch(
      /^export interface Cards2 \{$/m,
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('F21: a $shared model named like a resource class is named through the Shared namespace, as grid-js-sdk-417cbde7 names its shared models, so the SDK compiles', async () => {
    const { files, diagnostics } = await buildFixture(sharedClassConfig);

    expect(diagnostics.filter(({ code }) => code === 'Name/Collision')).toEqual([]);
    const cardsFile = contentOf(files, 'src/resources/accounts/cards.ts');
    expect(cardsFile).toMatch(/^export class Cards extends APIResource \{$/m);
    expect(cardsFile).toContain("import * as Shared from '../shared';");
    expect(cardsFile).toContain('APIPromise<Shared.Cards>');
    expect(cardsFile).not.toMatch(/import type \{[^}]*\bCards\b/);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });
});
