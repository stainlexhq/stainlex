import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { importGeneratedClient } from './stub-server.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/resource-tree/', import.meta.url),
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-resource-tree-'));

/** One build of the resource-tree fixture: its SDK model and every finding. */
interface IFixtureModel {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the resource-tree fixture's SDK model through the real pipeline.
 *
 * @param configText - the config; the fixture's own by default.
 * @returns the SDK model and the findings.
 */
async function buildModel(
  configText = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8'),
): Promise<IFixtureModel> {
  const configPath = join(temporaryDirectory, 'stainless.yml');
  writeFileSync(configPath, configText);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the resource-tree fixture did not load');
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
  return { model, diagnostics: collector.list() };
}

/** Reads the fixture's config, for the variants to edit. */
function readFixtureConfig(): string {
  return readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8');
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
    throw new Error(`${path} was not written; written: ${files.map((f) => f.path).join(', ')}`);
  }
  return file.content;
}

describe('the resource tree in TypeScript (F6)', () => {
  it('f6-acceptance-1: retrieve: get /accounts/{id} writes retrieve(id), id positional', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain(
      'retrieve(id: string, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toMatch(
      /return this\._client\.get\(`\/accounts\/\$\{encodeURIComponent\(id\)\}`, options\);/,
    );
  });

  it('f6-acceptance-3: create aliased to create_v2 calls the same endpoint with the same types', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain(
      'create(body: AccountCreateV2Params, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toContain(
      'createV2(body: AccountCreateV2Params, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(
      accounts.match(/this\._client\.post\('\/accounts', \{ body, \.\.\.options \}\)/g),
    ).toHaveLength(2);
    expect(accounts.match(/export interface AccountCreateV2Params/g)).toHaveLength(1);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('f6-acceptance-4: skip [go] excludes the method for go only and the build stays clean', async () => {
    const { model, diagnostics } = await buildModel();
    const files = await typeScriptWriter.write(model, context);
    const writtenText = files.map(({ content }) => content).join('\n');

    expect(contentOf(files, 'src/resources/accounts/accounts.ts')).toContain(
      'legacy(options?: RequestOptions): APIPromise<void> {',
    );
    expect(diagnostics.filter(({ severity }) => severity !== DiagnosticSeverity.note)).toEqual([]);
    expect(writtenText).not.toContain('internal(');
    expect(writtenText).not.toContain('/accounts/internal');
  });

  it('writes the sub-resource in the Stainless layout, as a property of its parent', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);

    expect(contentOf(files, 'src/resources/accounts.ts')).toContain(
      "export * from './accounts/index';",
    );
    expect(contentOf(files, 'src/resources/accounts/accounts.ts')).toContain(
      'cards: CardsAPI.Cards = new CardsAPI.Cards(this._client);',
    );
    expect(contentOf(files, 'src/resources/accounts/cards.ts')).toContain(
      'retrieve(cardID: string, options?: RequestOptions): APIPromise<CardRetrieveResponse> {',
    );
    expect(contentOf(files, 'src/resources/accounts/index.ts')).toContain("from './cards';");
    expect(contentOf(files, 'src/resources/index.ts')).toContain("from './accounts/accounts';");
    expect(contentOf(files, 'tests/api-resources/accounts/cards.test.ts')).toContain(
      "client.accounts.cards.retrieve('card_id')",
    );
  });

  it("endpoint tests import from 'acme'", async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);

    // The client-core runtime tests (task 125) import from `../src/internal`, as AN's do.
    const testFiles = files.filter(({ path }) => path.startsWith('tests/api-resources/'));
    expect(testFiles.length).toBeGreaterThan(0);
    for (const file of testFiles) {
      expect(file.content, file.path).toContain("import Acme from 'acme';");
    }
  });

  it('a resource with only subresources writes no empty test file', async () => {
    const config = readFixtureConfig()
      .replace(
        / {4}methods:\n {6}create: \{ type: alias[\s\S]*? {4}subresources:/,
        '    subresources:',
      )
      .replace('    models: { account: Account }\n', '');
    const { model } = await buildModel(config);

    const paths = (await typeScriptWriter.write(model, context)).map(({ path }) => path);

    expect(paths).toContain('tests/api-resources/accounts/cards.test.ts');
    expect(paths).not.toContain('tests/api-resources/accounts/accounts.test.ts');
  });

  it('writes $client methods on the client, with their types in top-level.ts', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);

    expect(contentOf(files, 'src/client.ts')).toContain(
      "health(options?: RequestOptions): APIPromise<HealthResponse> {\n    return this.get('/health', options);",
    );
    expect(contentOf(files, 'src/resources/top-level.ts')).toContain(
      'export interface HealthResponse',
    );
    expect(contentOf(files, 'tests/api-resources/top-level.test.ts')).toContain('client.health()');
  });

  it('writes descriptions and @deprecated with the typescript message, else the default', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain(
      '/**\n * Accounts hold money.\n *\n * @deprecated Use wallets instead.\n */\nexport class Accounts',
    );
    expect(accounts).toContain('  /**\n   * @deprecated Use retrieve instead.\n   */\n  legacy(');
  });

  it('an alias whose target is excluded from typescript declares the shared types itself, and the SDK compiles', async () => {
    const config = readFixtureConfig().replace(
      '      create_v2: post /accounts',
      '      create_v2: { endpoint: post /accounts, skip: [typescript] }',
    );
    const files = await typeScriptWriter.write((await buildModel(config)).model, context);
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain(
      'create(body: AccountCreateV2Params, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).not.toContain('createV2(');
    expect(accounts.match(/export interface AccountCreateV2Params/g)).toHaveLength(1);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it.each([
    [
      'a top-level resource named top_level beside client methods',
      ['  top_level:', '    methods:', '      list: get /accounts/legacy'],
      /top-level/,
    ],
    [
      'a sub-resource named like its parent',
      [
        '  wallets:',
        '    subresources:',
        '      wallets:',
        '        methods:',
        '          list: get /accounts/legacy',
        '      cards:',
        '        methods:',
        '          list: get /accounts/internal',
      ],
      /src\/resources\/wallets\/wallets\.ts/,
    ],
    [
      'a sub-resource named index',
      [
        '  wallets:',
        '    subresources:',
        '      index:',
        '        methods:',
        '          list: get /accounts/legacy',
      ],
      /src\/resources\/wallets\/index\.ts/,
    ],
    [
      'a top-level resource named index',
      ['  index:', '    methods:', '      list: get /accounts/legacy'],
      /src\/resources\/index\.ts/,
    ],
  ])(
    'lists %s, whose files would collide, naming the path',
    async (_title, resourceLines, path) => {
      const config = readFixtureConfig().replace(
        'targets:',
        [...resourceLines, 'targets:'].join('\n'),
      );
      const { model } = await buildModel(config);

      const shape = requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.filePathCollision,
      );

      expect(shape.specPointer).toBeNull();
      expect(shape.description).toMatch(path);
    },
  );

  it('lists a $client method whose name, cased, is a resource property of the client', async () => {
    const config = readFixtureConfig()
      .replace(
        '      health: get /health',
        ['      health: get /health', '      fooBar: get /accounts/legacy'].join('\n'),
      )
      .replace(
        'targets:',
        ['  foo_bar:', '    methods:', '      list: get /accounts/internal', 'targets:'].join('\n'),
      );
    const { model } = await buildModel(config);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.clientMemberCollision,
      ).description,
    ).toMatch(/fooBar is already a member/);
  });

  it('lists a top-level resource named like a member of the client base, such as fetch', async () => {
    const config = readFixtureConfig().replace(
      'targets:',
      ['  fetch:', '    methods:', '      list: get /accounts/internal', 'targets:'].join('\n'),
    );
    const { model } = await buildModel(config);

    const shape = requireShape(
      typeScriptWriter.findUnwritableShapes(model),
      UnwritableShapeKind.clientMemberCollision,
    );
    expect(shape).toEqual({
      kind: UnwritableShapeKind.clientMemberCollision,
      specPointer: null,
      configKeyPath: 'resources.fetch',
      owner: 'F21 (phase 2)',
      description: 'resource fetch: fetch is already a member of the client class',
      userPhrase: 'a name is already taken by another member of the client',
    });
  });

  it('lists a custom resource until F37, rather than writing it', async () => {
    const config = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8').replace(
      '    description: Accounts hold money.',
      '    description: Accounts hold money.\n    custom: true',
    );
    const { model } = await buildModel(config);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([
      expect.objectContaining({
        kind: UnwritableShapeKind.customResource,
        specPointer: null,
        configKeyPath: 'resources.accounts.custom',
        owner: 'F37 (phase 2)',
        description: 'resource accounts: custom: true hands it to custom code',
      }),
    ]);
  });

  it('Acme.Accounts is the Accounts class: assigned after the class and exported from its namespace', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const client = contentOf(files, 'src/client.ts');

    expect(client).toMatch(
      /\n}\n\nAcme\.Accounts = API\.Accounts;\n\nexport declare namespace Acme \{/,
    );
    expect(client).toContain('  export import Accounts = API.Accounts;');
    expect(client).not.toContain('Acme.Cards =');
  });

  it("Acme.Account is a type usable as Acme.Account: the namespace lists exactly the index's exports, in order", async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const indexNames = [
      ...contentOf(files, 'src/resources/index.ts').matchAll(/export \{([^}]*)\} from/g),
    ].flatMap(([, bindings]) =>
      (bindings ?? '')
        .split(',')
        .map((binding) => binding.trim().replace(/^type /, ''))
        .filter((name) => name !== ''),
    );
    const namespaceBody = /export declare namespace Acme \{\n([\s\S]*?)\n\}/.exec(
      contentOf(files, 'src/client.ts'),
    )?.[1];
    const namespaceNames = [
      ...(namespaceBody ?? '').matchAll(/export (?:import|type) (\w+) = (\w+)\.\1;/g),
    ].map(([, name, holder]) => `${holder ?? ''}.${name ?? ''}`);

    expect(namespaceBody).toContain('export type Account = API.Account;');
    expect(namespaceNames).toEqual([
      'Opts.RequestOptions',
      ...indexNames.map((name) => `API.${name}`),
    ]);
    expect(indexNames).toEqual(expect.arrayContaining(['Accounts', 'Account', 'HealthResponse']));
  });

  it('src/index.ts exports Acme beside type ClientOptions, with no BaseAcme without enable_treeshaking (H-M7 13); Logger and LogLevel come from src/client.ts alone, as in AN (OD-56)', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);

    expect(contentOf(files, 'src/index.ts')).toContain(
      "export { Acme, type ClientOptions } from './client';",
    );
    expect(contentOf(files, 'src/index.ts')).not.toContain('Logger');
    expect(contentOf(files, 'src/client.ts')).toContain(
      "export type { Logger, LogLevel } from './internal/utils/log';",
    );
  });

  it('a compile check: const x: Acme.Account = … compiles beside Acme.Accounts, Acme.RequestOptions and Logger', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const consumer: IOutputFile = {
      path: 'src/namespace-consumer.ts',
      content: [
        "import { Acme } from './index';",
        "import type { Logger, LogLevel } from './client';",
        '',
        "const x: Acme.Account = { id: 'acc_1' };",
        'const accounts: Acme.Accounts = new Acme.Accounts(new Acme());',
        'const options: Acme.RequestOptions = { timeout: 1 };',
        "const level: LogLevel = 'warn';",
        'const logger: Logger | null = null;',
        'export const used = [x, accounts, options, level, logger, Acme.Accounts];',
        '',
      ].join('\n'),
    };

    expect(compileStrictly([...files, consumer], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });

  it("writes AN's root modules as re-exports, so <pkg>/error, /uploads, /resources, /streaming, /resource and /api-promise resolve, and no /pagination without pagination (H-M7 11)", async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);

    expect(files.map(({ path }) => path)).not.toContain('src/pagination.ts');
    for (const name of ['api-promise', 'error', 'resource', 'streaming', 'uploads']) {
      expect(contentOf(files, `src/${name}.ts`)).toContain(
        `/**\n * @deprecated Import from ./core/${name} instead\n */\nexport * from './core/${name}';\n`,
      );
    }
    expect(contentOf(files, 'src/resources.ts')).toMatch(
      /\n\nexport \* from '\.\/resources\/index';\n$/,
    );
  });

  it('lists a model the root index re-exports named like a fixed member of the client namespace, such as RequestOptions (OD-56)', async () => {
    const { model } = await buildModel();
    const renamed: ISdkModel = {
      ...model,
      models: model.models.map((definition) =>
        definition.name === 'Account' ? { ...definition, name: 'RequestOptions' } : definition,
      ),
    };

    expect(typeScriptWriter.findUnwritableShapes(renamed)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: UnwritableShapeKind.clientMemberCollision,
          owner: 'F21 (phase 2)',
          description:
            'model RequestOptions: RequestOptions is already a member of the client namespace',
        }),
      ]),
    );
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });

  it.each(['Errors', 'JSONLDecoder', 'Stream', 'VERSION'])(
    'lists a model named %s, a binding the client file imports, as clientMemberCollision (task 116)',
    async (name) => {
      const { model } = await buildModel();
      const renamed: ISdkModel = {
        ...model,
        models: model.models.map((definition) =>
          definition.name === 'Account' ? { ...definition, name } : definition,
        ),
      };

      expect(typeScriptWriter.findUnwritableShapes(renamed)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: UnwritableShapeKind.clientMemberCollision,
            owner: 'F21 (phase 2)',
            description: `model ${name}: ${name} collides with a runtime export of the SDK`,
          }),
        ]),
      );
    },
  );

  it('no longer refuses a webhook-unwrap method, now F17 writes it (task 80)', async () => {
    const { model } = await buildModel();
    const webhookMethod: IWebhookUnwrapMethodModel = {
      name: 'unwrap',
      event: {
        kind: TypeReferenceKind.primitive,
        primitive: PrimitiveKind.unknown,
        format: null,
        constraints: null,
        isNullable: false,
        isRecursionCut: false,
      },
      discriminator: null,
      key: null,
      description: null,
      summary: null,
      deprecation: null,
      excludedTargets: [],
      cli: { isEnabled: true },
      configKeyPath: 'resources.accounts.methods.unwrap',
      eventSpecPointers: [],
    };
    const withWebhooks = (excludedTargets: readonly string[]): ISdkModel => ({
      ...model,
      resources: model.resources.map((resource) =>
        resource.name === 'accounts'
          ? { ...resource, webhookUnwrapMethods: [{ ...webhookMethod, excludedTargets }] }
          : resource,
      ),
    });

    expect(typeScriptWriter.findUnwritableShapes(withWebhooks([]))).toEqual([]);
    expect(typeScriptWriter.findUnwritableShapes(withWebhooks(['typescript']))).toEqual([]);
  });
});

/** The generated client module, as the sub-resource runtime check reads it. */
interface ISubresourceClientModule {
  Acme: (new (options: Record<string, unknown>) => {
    accounts: { cards: { limits: object } };
  }) & {
    Accounts: { Cards: (new (...args: never[]) => object) & { Limits: new () => object } };
  };
}

/** The fixture with a grandchild: `accounts.cards.limits`, on the endpoint TypeScript skips. */
function readDepthTwoConfig(): string {
  return readFixtureConfig()
    .replace('      internal: { endpoint: get /accounts/internal, skip: [typescript] }\n', '')
    .replace(
      '          retrieve: get /accounts/cards/{card_id}\n',
      [
        '          retrieve: get /accounts/cards/{card_id}',
        '        subresources:',
        '          limits:',
        '            methods:',
        '              retrieve: get /accounts/internal',
        '',
      ].join('\n'),
    );
}

describe('a resource namespace re-exports its sub-resources, as the reference SDK does', () => {
  it('Accounts.Cards is the Cards class: assigned after the class and exported from the namespace with its types', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const accounts = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accounts).toContain('\nAccounts.Cards = CardsAPI.Cards;\n');
    expect(accounts).toMatch(
      /export declare namespace Accounts \{[\s\S]*export import Cards = CardsAPI\.Cards;\n\s*export type CardRetrieveResponse = CardsAPI\.CardRetrieveResponse;\n/,
    );
    expect(accounts.indexOf('Accounts.Cards = CardsAPI.Cards;')).toBeLessThan(
      accounts.indexOf('export declare namespace Accounts'),
    );
  });

  it('a compile check: Acme.Accounts.Cards constructs and Acme.Accounts.CardRetrieveResponse is a type', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const consumer: IOutputFile = {
      path: 'src/subresource-consumer.ts',
      content: [
        "import { Acme } from './index';",
        '',
        'const cards: Acme.Accounts.Cards = new Acme.Accounts.Cards(new Acme());',
        'type Card = Acme.Accounts.CardRetrieveResponse;',
        'export const used: [Acme.Accounts.Cards, Card | null] = [cards, null];',
        '',
      ].join('\n'),
    };

    expect(compileStrictly([...files, consumer], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('at runtime Acme.Accounts.Cards is the class client.accounts.cards is built from', async () => {
    const files = await typeScriptWriter.write((await buildModel()).model, context);
    const { Acme } = await importGeneratedClient<ISubresourceClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new Acme({ apiKey: 'key', baseURL: 'http://127.0.0.1:1' });

    expect(typeof Acme.Accounts.Cards).toBe('function');
    expect(client.accounts.cards).toBeInstanceOf(Acme.Accounts.Cards);
  });

  it('depth 2: Acme.Accounts.Cards.Limits is a type and the class client.accounts.cards.limits is built from', async () => {
    const files = await typeScriptWriter.write(
      (await buildModel(readDepthTwoConfig())).model,
      context,
    );
    const consumer: IOutputFile = {
      path: 'src/depth-two-consumer.ts',
      content: [
        "import { Acme } from './index';",
        '',
        'const limits: Acme.Accounts.Cards.Limits = new Acme().accounts.cards.limits;',
        'export const used: Acme.Accounts.Cards.Limits = limits;',
        '',
      ].join('\n'),
    };
    const { Acme } = await importGeneratedClient<ISubresourceClientModule>(
      files,
      temporaryDirectory,
    );

    expect(contentOf(files, 'src/resources/accounts/cards/cards.ts')).toContain(
      'Cards.Limits = LimitsAPI.Limits;',
    );
    expect(new Acme({ baseURL: 'http://127.0.0.1:1' }).accounts.cards.limits).toBeInstanceOf(
      Acme.Accounts.Cards.Limits,
    );
    expect(compileStrictly([...files, consumer], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });
});
