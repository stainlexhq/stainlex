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
 * The acme config with the model `cards` of `accounts`, which `accounts.cards.retrieve` returns:
 * hypeman's `SnapshotSchedule` beside `instances.snapshot_schedule` (H-M7 7).
 */
const subresourceReturnConfig = clashConfig.replace(
  'models: { cards: BankAccount }',
  'models: { cards: Card }',
);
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
/**
 * The shared-class config with `type: alias` models of the clashing `$shared` model: one in
 * `accounts`, another file, and one in `accounts.cards`, the file that declares the class (review
 * I-1).
 */
const sharedAliasConfig = sharedClassConfig
  .replace(
    `  accounts:
    methods:`,
    `  accounts:
    models: { card_alias: { type: alias, to: $shared.cards } }
    methods:`,
  )
  .replace(
    `      cards:
        methods:`,
    `      cards:
        models: { card_copy: { type: alias, to: $shared.cards } }
        methods:`,
  );
/**
 * The shared-class config with \`accounts.retrieve_card\`, which, like \`accounts.cards.retrieve\`,
 * returns the card composed with extra string properties (review I-2).
 */
const sharedNestedConfig = sharedClassConfig.replace(
  `      retrieve: get /accounts/{account_id}
`,
  `      retrieve: get /accounts/{account_id}
      retrieve_card: get /accounts/{account_id}/cards/{card_id}
`,
);
/** The shared-class config with a nested resource whose class is `Shared` (review M-1). */
const sharedClassNamedSharedConfig = sharedClassConfig.replace(
  `      cards:
        methods:`,
  `      shared:
        methods:
          retrieve: get /cards/{card_id}/freeze
      cards:
        methods:`,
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-class-clash-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** One loaded clash fixture: its SDK model and the findings so far. */
interface IClashModel {
  model: ISdkModel;
  collector: DiagnosticCollector;
}

/** One build of the clash fixture: its written files and findings. */
interface IClashBuild {
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
}

/**
 * Loads a clash fixture through the real pipeline into its SDK model.
 *
 * @param configText - the fixture's config.
 * @param specPath - the fixture's spec; the acme models spec by default.
 * @returns the SDK model and the findings.
 */
async function loadFixture(
  configText: string,
  specPath = join(fixtureDirectory, 'openapi/models.yaml'),
): Promise<IClashModel> {
  const configPath = join(temporaryDirectory, 'stainless.yml');
  writeFileSync(configPath, configText);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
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
  return { model, collector };
}

/**
 * Builds a clash fixture through the real pipeline and writes its TypeScript SDK.
 *
 * @param configText - the fixture's config; the sub-resource clash by default.
 * @param specPath - the fixture's spec; the acme models spec by default.
 * @returns the written files and the findings.
 */
async function buildFixture(configText = clashConfig, specPath?: string): Promise<IClashBuild> {
  const { model, collector } = await loadFixture(configText, specPath);
  return { files: await typeScriptWriter.write(model, context), diagnostics: collector.list() };
}

/**
 * Writes the acme models spec with an inline \`meta\` object on \`Card\`, and both card endpoints
 * answering \`CardEnvelope\`: the card composed with extra string properties, whose index signature
 * is widened over \`Card\`'s properties, \`meta\`'s nested name among them.
 *
 * @returns the spec's path.
 */
function writeNestedCardSpec(): string {
  const specPath = join(temporaryDirectory, 'nested-card.yaml');
  const cardResponse = (description: string): string => `          description: ${description}
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Card'
`;
  const envelopeResponse = (description: string): string =>
    cardResponse(description).replace("/Card'", "/CardEnvelope'");
  const spec = readFileSync(join(fixtureDirectory, 'openapi/models.yaml'), 'utf8')
    .replace(cardResponse('The card.'), envelopeResponse('The card.'))
    .replace(cardResponse('One card of the account.'), envelopeResponse('One card of the account.'))
    .replace(
      `        status:
          $ref: '#/components/schemas/CardStatus'
`,
      `        status:
          $ref: '#/components/schemas/CardStatus'
        meta:
          type: object
          properties: { tag: { type: string } }
    CardEnvelope:
      allOf:
        - $ref: '#/components/schemas/Card'
        - type: object
          additionalProperties: { type: string }
`,
    );
  writeFileSync(specPath, spec);
  return specPath;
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
  it('hypeman-ts-22f83f9d SnapshotSchedule2: the model keeps its name in the parent, the class is neither assigned nor exported there, and the class file names the model through the parent module, as H does', async () => {
    const { files, diagnostics } = await buildFixture(subresourceReturnConfig);

    expect(diagnostics.filter(({ code }) => code === 'Name/Collision')).toEqual([]);
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');
    expect(accountsFile).toMatch(/^export interface Cards \{$/m);
    expect(accountsFile).toContain('cards: CardsAPI.Cards = new CardsAPI.Cards(this._client);');
    expect(accountsFile).toContain('type Cards as Cards');
    expect(accountsFile).not.toContain('Accounts.Cards = CardsAPI.Cards;');
    expect(accountsFile).not.toContain('export import Cards =');
    const cardsFile = contentOf(files, 'src/resources/accounts/cards.ts');
    expect(cardsFile).toMatch(/^export class Cards extends APIResource \{$/m);
    expect(cardsFile).toContain("import * as AccountsAPI from './accounts';");
    expect(cardsFile).toContain('APIPromise<AccountsAPI.Cards>');
    expect(contentOf(files, 'src/resources/accounts/index.ts')).not.toMatch(/\{ Cards\b/);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('with enable_treeshaking, a model named like a sub-resource class keeps its name too, and the SDK compiles', async () => {
    const { files } = await buildFixture(
      subresourceReturnConfig.replace(
        'package_name: acme }',
        'package_name: acme, options: { enable_treeshaking: true } }',
      ),
    );

    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');
    expect(accountsFile).toContain('Accounts.BaseCards = CardsAPI.BaseCards;');
    expect(accountsFile).not.toContain('Accounts.Cards = CardsAPI.Cards;');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it("hypeman-ts-22f83f9d SnapshotSchedule2: a caller's types name the model Acme.Cards and Acme.Accounts.Cards, and what the sub-resource returns is that model", async () => {
    const { files } = await buildFixture(subresourceReturnConfig);
    const caller: IOutputFile = {
      path: 'src/caller.ts',
      content: `import Acme from './index';
export async function readCard(client: Acme): Promise<Acme.Cards> {
  const nested: Acme.Accounts.Cards = await client.accounts.cards.retrieve('card');
  return nested;
}
`,
    };

    expect(compileStrictly([...files, caller], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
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

  it('F21 review I-1: a type: alias of the clashing $shared model is written Shared.<name>, in another file and in the class file, so the SDK compiles', async () => {
    const { files } = await buildFixture(sharedAliasConfig);

    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');
    expect(accountsFile).toContain('export type CardAlias = Shared.Cards;');
    expect(accountsFile).toContain("import * as Shared from '../shared';");
    const cardsFile = contentOf(files, 'src/resources/accounts/cards.ts');
    expect(cardsFile).toContain('export type CardCopy = Shared.Cards;');
    expect(cardsFile).not.toMatch(/import type \{[^}]*\bCards\b/);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('F21 review I-2: the nested name of the clashing $shared model is written Shared.<name>.<nested> where an index signature widens over it, so the SDK compiles', async () => {
    const { files } = await buildFixture(sharedNestedConfig, writeNestedCardSpec());

    expect(contentOf(files, 'src/resources/shared.ts')).toContain('meta?: Shared.Cards.Meta;');
    expect(contentOf(files, 'src/resources/accounts/accounts.ts')).toContain('Shared.Cards.Meta');
    expect(contentOf(files, 'src/resources/accounts/cards.ts')).toContain('Shared.Cards.Meta');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('F21 review M-1: a resource class named Shared, beside a $shared model written through Shared, is refused as a client member collision', async () => {
    const { model } = await loadFixture(sharedClassNamedSharedConfig);

    expect(
      typeScriptWriter
        .inspect(model)
        .shapes.filter(({ description }) => description.includes('Shared'))
        .map(({ kind, description }) => [kind, description]),
    ).toEqual([
      [
        'clientMemberCollision',
        'resource accounts.shared: Shared is the namespace a $shared model named like a resource class is written through',
      ],
    ]);
  });
});
