import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m1/', import.meta.url),
);
const fixtureConfig = readFileSync(
  join(fixtureDirectory, 'stainless.subresource-models.yml'),
  'utf8',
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-subresource-models-'));

/** One build of the sub-resource models fixture: its SDK model, written files and findings. */
interface ISubresourceBuild {
  model: ISdkModel;
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the fixture through the real pipeline and writes its TypeScript SDK.
 *
 * @param configText - the config; the fixture's own by default.
 * @returns the SDK model, the written files and the findings.
 */
async function buildFixture(configText = fixtureConfig): Promise<ISubresourceBuild> {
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
    throw new Error('the sub-resource models fixture did not load');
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
  const files = await typeScriptWriter.write(model, context);
  return { model, files, diagnostics: collector.list() };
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

describe('models declared under sub-resources (F7, M1b task 31)', () => {
  it('declares a sub-resource model in its resource file, named by its config key', async () => {
    const { model, files, diagnostics } = await buildFixture();

    expect(diagnostics.filter(({ code }) => code === 'Config/NotYetHonoured')).toEqual([]);
    expect(model.models.map(({ name, resourcePath }) => [name, resourcePath])).toEqual([
      ['Address', ['$shared']],
      ['Account', ['accounts', 'ledgers']],
      ['Card', ['accounts', 'ledgers', 'entries']],
      ['Merchant', ['cards']],
    ]);
    expect(contentOf(files, 'src/resources/accounts/ledgers/ledgers.ts')).toMatch(
      /export interface Account \{/,
    );
    expect(contentOf(files, 'src/resources/accounts/ledgers/ledgers.ts')).not.toMatch(
      /export interface Card \{/,
    );
    expect(contentOf(files, 'src/resources/accounts/accounts.ts')).not.toMatch(
      /export interface Account \{/,
    );
  });

  it('declares a depth-3 model in its own file, exported up the index chain', async () => {
    const { files } = await buildFixture();

    expect(contentOf(files, 'src/resources/accounts/ledgers/entries.ts')).toMatch(
      /export interface Card \{/,
    );
    expect(contentOf(files, 'src/resources/accounts/ledgers/index.ts')).toMatch(
      /export \{ Entries, type Card \} from '\.\/entries';/,
    );
    expect(contentOf(files, 'src/resources/accounts/index.ts')).toContain(
      "export { Ledgers, type Account, type LedgerCreateParams } from './ledgers/ledgers';",
    );
  });

  it("imports a sub-resource model into its parent's method rather than redeclaring it", async () => {
    const { files } = await buildFixture();
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain("import type { Account } from './ledgers/ledgers';");
    expect(accounts).toContain(
      'retrieve(accountID: string, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts.match(/interface Account\b/g)).toBeNull();
  });

  it("imports a depth-3 model into a sibling resource's method", async () => {
    const { files } = await buildFixture();
    const cards = contentOf(files, 'src/resources/cards.ts');

    expect(cards).toContain("import type { Card } from './accounts/ledgers/entries';");
    expect(cards).toContain(
      'retrieve(cardID: string, options?: RequestOptions): APIPromise<Card> {',
    );
    expect(cards.match(/interface Card\b/g)).toBeNull();
  });

  it('imports a $shared model into a sub-resource model from the shared file', async () => {
    const { files } = await buildFixture();

    expect(contentOf(files, 'src/resources/accounts/ledgers/entries.ts')).toContain(
      "import type { Address } from '../../shared';",
    );
    expect(contentOf(files, 'src/resources/shared.ts')).toMatch(/export interface Address \{/);
  });

  it('raises Model/DuplicateName for one name under two sibling sub-resources, with no ancestor prefix', async () => {
    const { diagnostics } = await buildFixture(
      fixtureConfig.replace(
        '        subresources:\n          entries:',
        "      journals:\n        models: { account: '#/components/schemas/Card' }\n        subresources:\n          entries:",
      ),
    );

    expect(
      diagnostics
        .filter(({ code }) => code === 'Model/DuplicateName')
        .map(({ severity, message }) => [severity, message]),
    ).toEqual([
      [
        'error',
        'The model accounts.journals.account is named Account, as accounts.ledgers.account already is, so it is left out.',
      ],
    ]);
  });

  it.each([
    [
      'a depth-3 resource excluded from typescript',
      (config: string): string =>
        config.replace('          entries:\n', '          entries:\n            only: [python]\n'),
    ],
    [
      'a sub-resource excluded from typescript, with its own sub-resource',
      (config: string): string =>
        config.replace('      ledgers:\n', '      ledgers:\n        only: [python]\n'),
    ],
    [
      'a sub-resource dropped as Resource/HasConflict',
      (config: string): string =>
        config.replace('      list: get /accounts\n', '      ledgers: get /accounts\n'),
    ],
  ])(
    'writes the models of %s to a models-only file that imports its parent, and compiles',
    async (_title, vary) => {
      const { files } = await buildFixture(
        vary(fixtureConfig).replace(
          "models: { card: '#/components/schemas/Card' }",
          "models: { card: '#/components/schemas/Card', card_account: { type: alias, to: accounts.ledgers.account } }",
        ),
      );
      const entries = contentOf(files, 'src/resources/accounts/ledgers/entries.ts');

      expect(entries).toContain("import type { Account } from '../ledgers';");
      expect(entries).toContain('export type CardAccount = Account;');
      expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
    },
  );

  it('compiles for a plain strict consumer and under the SDK flags', async () => {
    const { files } = await buildFixture();

    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });
});
