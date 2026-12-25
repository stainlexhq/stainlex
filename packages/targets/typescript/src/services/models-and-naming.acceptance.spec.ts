import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, type IUnwritableShape, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m1/', import.meta.url),
);
/** The fixture's config, which TypeScript writes in full since M1b task 37. */
const fixtureConfigPath = join(fixtureDirectory, 'stainless.yml');
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-models-and-naming-'));

/** One build of the acme M1 fixture: its SDK model, what the writer wrote and every finding. */
interface IFixtureBuild {
  model: ISdkModel;
  /** The written files; none when the writer lists an unwritable shape, as core writes none then. */
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
  /** What the TypeScript writer cannot write yet. */
  shapes: readonly IUnwritableShape[];
}

/** One type a generated resource file exports at top level. */
interface IExportedTypeName {
  file: string;
  name: string;
}

/** An `export namespace` block open at one indentation, while a file is read. */
interface INamespaceFrame {
  indent: number;
  name: string;
}

/** One row of the committed list of the fixture's exported type names, with its F7 rule. */
interface IExpectedTypeName extends IExportedTypeName {
  rule: string;
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the acme M1 fixture through the real pipeline and writes its TypeScript SDK.
 *
 * @param specPath - the root spec, relative to the fixture directory, or absolute (a scratch copy,
 *   which may be on another drive, where `relative` cannot reach it).
 * @param configPath - the config, absolute; the fixture's `stainless.yml` by default.
 * @returns the SDK model, the written files and the findings.
 */
async function buildFixture(
  specPath = 'openapi/models.yaml',
  configPath = fixtureConfigPath,
): Promise<IFixtureBuild> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [resolve(fixtureDirectory, specPath)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the acme M1 fixture did not load with ${specPath}`);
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
  const shapes = typeScriptWriter.findUnwritableShapes(model);
  const files = shapes.length === 0 ? await typeScriptWriter.write(model, context) : [];
  return { model, files, diagnostics: collector.list(), shapes };
}

/**
 * Writes the fixture's config with one text replaced and extra top-level lines appended, for a
 * variant build.
 *
 * @param extraLines - YAML appended to the fixture's `stainless.yml`.
 * @param replaced - text of the fixture's config to replace, or `''` for none.
 * @param replacement - what replaces it.
 * @returns the variant config's path.
 */
function writeConfigVariant(extraLines: string, replaced = '', replacement = ''): string {
  const configPath = join(temporaryDirectory, 'stainless.yml');
  const fixtureConfig = readFileSync(fixtureConfigPath, 'utf8');
  const variantConfig =
    replaced === '' ? fixtureConfig : fixtureConfig.replace(replaced, replacement);
  writeFileSync(configPath, `${variantConfig}${extraLines}`);
  return configPath;
}

/** The fixture's `card` model entry, which the writer-rule variants replace. */
const cardModelEntry = "card: '#/components/schemas/Card'";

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

/**
 * Lists every type a generated resource file exports at top level, in file order.
 *
 * @param files - the writer's output.
 * @returns each exported interface or type alias, with the file it is in.
 */
function listExportedTypeNames(files: readonly IOutputFile[]): IExportedTypeName[] {
  return files
    .filter(
      (file) => file.path.startsWith('src/resources/') && file.path !== 'src/resources/index.ts',
    )
    .flatMap((file) => listFileTypeNames(file));
}

/**
 * Lists the types one formatted file exports, a type nested in `export namespace` blocks named by
 * its path through them (`AccountCreateParams.Address`).
 *
 * @param file - one generated file.
 * @returns each exported interface or type alias, in file order.
 */
function listFileTypeNames(file: IOutputFile): IExportedTypeName[] {
  const namespaces: INamespaceFrame[] = [];
  // A resource's `export declare namespace` only re-exports names declared elsewhere (its own types
  // and, since M3 task 223a, its sub-resources' types), so it names no type of its own.
  const declarations = file.content.replace(/^export declare namespace \w+ \{\n[\s\S]*?^\}$/gm, '');
  return declarations.split('\n').flatMap((line) => {
    const match = /^( *)export (namespace|interface|type) (\w+)/.exec(line);
    if (match === null) {
      return [];
    }
    const [, indentation = '', keyword, name = ''] = match;
    while ((namespaces.at(-1)?.indent ?? -1) >= indentation.length) {
      namespaces.pop();
    }
    if (keyword === 'namespace') {
      namespaces.push({ indent: indentation.length, name });
      return [];
    }
    return [{ file: file.path, name: [...namespaces.map((frame) => frame.name), name].join('.') }];
  });
}

describe('models and naming (F7)', () => {
  it('f7-acceptance-1: retrieve, create and list all return Account', async () => {
    const { model, files } = await buildFixture();
    const accounts = model.resources.find((resource) => resource.name === 'accounts');
    const responseOf = (methodName: string): unknown =>
      accounts?.methods.find((method) => method.name === methodName)?.responseType;
    const accountReference = {
      kind: TypeReferenceKind.model,
      name: 'Account',
      isNullable: false,
      isEmptyObject: false,
    };
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(responseOf('retrieve')).toEqual(accountReference);
    expect(responseOf('create')).toEqual(accountReference);
    expect(responseOf('list')).toMatchObject({
      kind: TypeReferenceKind.array,
      items: accountReference,
    });
    expect(accountsFile).toMatch(
      /retrieve\(accountID: string, options\?: RequestOptions\): APIPromise<Account>/,
    );
    expect(accountsFile).toMatch(/create\([^)]*\): APIPromise<Account>/);
    expect(accountsFile).toContain('export type AccountsSinglePage = SinglePage<Account>;');
    expect(accountsFile).not.toContain('AccountListResponse');
  });

  it('f7-acceptance-2: a declared model covers only $refs to its schema, so inline copies of Account get inferred names, and the SDK compiles', async () => {
    const { files, shapes } = await buildFixture('inlined/models.yaml');
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(shapes).toEqual([]);
    expect(accountsFile).toMatch(
      /retrieve\(accountID: string, options\?: RequestOptions\): APIPromise<AccountRetrieveResponse>/,
    );
    expect(accountsFile).toMatch(/create\([^)]*\): APIPromise<AccountCreateResponse>/);
    expect(accountsFile).toContain('export interface AccountRetrieveResponse {');
    expect(accountsFile).toMatch(/export interface AccountListResponse \{\s+id: string;/);
    expect(accountsFile).toContain(
      'export type AccountListResponsesSinglePage = SinglePage<AccountListResponse>;',
    );
    expect(accountsFile).not.toContain('AccountListResponseItem');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('f7-acceptance-2: listing the inline copies of Account in its deduplicate makes retrieve, create and list return Account again, and the SDK compiles', async () => {
    const responseSchema = (path: string, verb: string): string =>
      `#/paths/${path}/${verb}/responses/200/content/application~1json/schema`;
    const inlineCopies = [
      responseSchema('~1accounts~1{account_id}', 'get'),
      responseSchema('~1accounts', 'post'),
      `${responseSchema('~1accounts', 'get')}/items`,
    ];
    const configPath = writeConfigVariant(
      '',
      'models: { account: Account }',
      `models: { account: { openapi_uri: Account, deduplicate: ['${inlineCopies.join("', '")}'] } }`,
    );
    const { model, files, shapes, diagnostics } = await buildFixture(
      'inlined/models.yaml',
      configPath,
    );
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(shapes).toEqual([]);
    expect(
      diagnostics.filter(({ code }) => ['Model/NotFound', 'Config/NotYetHonoured'].includes(code)),
    ).toEqual([]);
    expect(
      model.resources
        .find((resource) => resource.name === 'accounts')
        ?.methods.map(({ name, responseType }) => [name, responseType]),
    ).toEqual([
      [
        'retrieve',
        { kind: TypeReferenceKind.model, name: 'Account', isNullable: false, isEmptyObject: false },
      ],
      [
        'create',
        { kind: TypeReferenceKind.model, name: 'Account', isNullable: false, isEmptyObject: false },
      ],
      [
        'list',
        expect.objectContaining({
          kind: TypeReferenceKind.array,
          items: {
            kind: TypeReferenceKind.model,
            name: 'Account',
            isNullable: false,
            isEmptyObject: false,
          },
        }),
      ],
    ]);
    expect(accountsFile).toMatch(
      /retrieve\(accountID: string, options\?: RequestOptions\): APIPromise<Account>/,
    );
    expect(accountsFile).toMatch(/create\([^)]*\): APIPromise<Account>/);
    expect(accountsFile).toContain('export type AccountsSinglePage = SinglePage<Account>;');
    expect(accountsFile).not.toContain('AccountListResponse');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('force_params_generation sets isParamsForced and changes no TypeScript', async () => {
    const plain = await buildFixture();
    const configPath = writeConfigVariant(
      '',
      'models: { account: Account }',
      'models: { account: { openapi_uri: Account, force_params_generation: true } }',
    );
    const forced = await buildFixture('openapi/models.yaml', configPath);

    expect(forced.model.models.find(({ name }) => name === 'Account')?.isParamsForced).toBe(true);
    expect(forced.files).toEqual(plain.files);
    expect(forced.files.length).toBeGreaterThan(0);
  });

  it('f7-acceptance-3: custom_casings acme pascal ACME renders AcmeClient as ACMEClient', async () => {
    const configPath = writeConfigVariant(
      'custom_casings:\n  acme: { pascal: ACME }\n',
      'models: { address: Address }',
      'models: { address: Address, acme_client: Merchant }',
    );
    const { model, files } = await buildFixture('openapi/models.yaml', configPath);

    expect(model.models.map(({ name }) => name)).toContain('ACMEClient');
    expect(contentOf(files, 'src/resources/shared.ts')).toContain('export interface ACMEClient {');
    expect(contentOf(files, 'src/client.ts')).toContain('export class ACME {');
  });

  it("f7-acceptance-5: the synthetic fixture's exported type names equal the committed list, each name derived from an F7 rule", async () => {
    const { files, diagnostics } = await buildFixture();
    const expected = JSON.parse(
      readFileSync(join(fixtureDirectory, 'exported-type-names.json'), 'utf8'),
    ) as IExpectedTypeName[];

    expect(diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error)).toEqual([]);
    expect(expected.every(({ rule }) => rule.length > 0)).toBe(true);
    expect(listExportedTypeNames(files)).toEqual(
      expected.map(({ file, name }) => ({ file, name })),
    );
  });
});

describe('models and naming: the TypeScript writer rule (F7)', () => {
  it('exports constants.package from src/index.ts, in config order', async () => {
    const configPath = writeConfigVariant(
      'constants:\n  package:\n    DEFAULT_REGION: eu\n    MAX_PAGES: 3\n',
    );
    const { files } = await buildFixture('openapi/models.yaml', configPath);

    expect(contentOf(files, 'src/index.ts')).toMatch(
      /export const DEFAULT_REGION = 'eu';\s+export const MAX_PAGES = 3;/,
    );
  });

  it('writes a deprecated model with @deprecated and its message', async () => {
    const configPath = writeConfigVariant(
      '',
      cardModelEntry,
      "card: { openapi_uri: '#/components/schemas/Card', deprecated: Use Account. }",
    );
    const { files } = await buildFixture('openapi/models.yaml', configPath);

    expect(contentOf(files, 'src/resources/cards.ts')).toContain(
      '/**\n * @deprecated Use Account.\n */\nexport interface Card {',
    );
  });

  it('refuses a model excluded from typescript that a method still uses, rather than leaving a dangling name', async () => {
    const configPath = writeConfigVariant(
      '',
      cardModelEntry,
      "card: { openapi_uri: '#/components/schemas/Card', skip: [node] }",
    );

    const { shapes } = await buildFixture('openapi/models.yaml', configPath);
    const shape = requireShape(shapes, UnwritableShapeKind.excludedModelUsed);

    expect(shapes).toHaveLength(1);
    expect(shape.specPointer).toBe('/components/schemas/Card');
    expect(shape.description).toMatch(/model Card: it is excluded from typescript/);
  });

  it('writes a model with a param_model as its own interface and lists nothing for the link', async () => {
    const configPath = writeConfigVariant(
      '',
      cardModelEntry,
      "card: { openapi_uri: '#/components/schemas/Card', param_model: $shared.address }",
    );
    const { shapes, files } = await buildFixture('openapi/models.yaml', configPath);

    expect(shapes).toEqual([]);
    expect(contentOf(files, 'src/resources/cards.ts')).toContain('export interface Card {');
  });

  it('a typescript type_name on a declared model renames its interface and every use: other files, its nested types and an alias; the SDK compiles', async () => {
    const specPath = join(temporaryDirectory, 'renamed-address.yaml');
    const spec = readFileSync(join(fixtureDirectory, 'openapi/models.yaml'), 'utf8')
      .replace(
        "      $ref: './schemas/account.yaml#/Account'\n",
        '      type: object\n      properties: { id: { type: string } }\n',
      )
      .replace(
        '    Address:\n      type: object\n',
        [
          '    Address:',
          '      type: object',
          '      x-stainless-naming: { typescript: { type_name: PostalAddress }, go: { type_name: GoAddress } }',
          '',
        ].join('\n'),
      )
      .replace(
        '        city:\n          type: string\n',
        [
          '        city:',
          '          type: string',
          '        geo:',
          '          type: object',
          '          properties: { lat: { type: number } }',
          '',
        ].join('\n'),
      );
    writeFileSync(specPath, spec);
    const { files, shapes, model } = await buildFixture(specPath);
    const sharedFile = contentOf(files, 'src/resources/shared.ts');
    const cardsFile = contentOf(files, 'src/resources/cards.ts');

    expect(model.models.map(({ name }) => name)).toContain('Address');
    expect(shapes).toEqual([]);
    expect(sharedFile).toContain('export interface PostalAddress {');
    expect(sharedFile).toContain('geo?: PostalAddress.Geo;');
    expect(sharedFile).toMatch(/export namespace PostalAddress \{\s+export interface Geo \{/);
    expect(sharedFile).not.toMatch(/\bAddress\b/);
    expect(cardsFile).toContain(
      "import type { PostalAddress, PostalAddressParam } from './shared';",
    );
    expect(cardsFile).toContain('billing_address?: PostalAddressParam;');
    expect(cardsFile).toContain('billing_address?: PostalAddress;');
    expect(cardsFile).toContain('export type CardAddress = PostalAddress;');
    expect(cardsFile).not.toMatch(/\bAddress\b/);
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('a typescript type_name may take the response name of a paginated method that declares no list body (Task 493 review, M1)', async () => {
    const specPath = join(temporaryDirectory, 'phantom-response-name.yaml');
    const spec = readFileSync(join(fixtureDirectory, 'openapi/models.yaml'), 'utf8').replace(
      '    Address:\n      type: object\n',
      [
        '    Address:',
        '      type: object',
        '      x-stainless-naming: { typescript: { type_name: AccountListResponse } }',
        '',
      ].join('\n'),
    );
    writeFileSync(specPath, spec);
    const { files, shapes } = await buildFixture(specPath);

    expect(shapes).toEqual([]);
    expect(contentOf(files, 'src/resources/shared.ts')).toContain(
      'export interface AccountListResponse {',
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('the resource index re-exports a $shared Param form beside its model, and an alias Param form beside its alias (OD-64)', async () => {
    const { files } = await buildFixture();
    const index = contentOf(files, 'src/resources/index.ts');

    expect(index).toMatch(/export \{ type Address, type AddressParam \} from '\.\/shared';/);
    expect(index).toContain('type CardAddress,\n  type CardAddressParam,');
    expect(contentOf(files, 'src/resources/cards.ts')).toContain(
      'export type CardAddressParam = AddressParam;',
    );
  });

  it('writes nested inline objects as <Parent>.<Property> types in a namespace under their parent', async () => {
    const { files } = await buildFixture();
    const accountsFile = contentOf(files, 'src/resources/accounts/accounts.ts');

    expect(accountsFile).toContain('address?: AccountCreateParams.Address;');
    expect(accountsFile).toMatch(
      /export namespace AccountCreateParams \{\s+export interface Address \{\s+line1: string;\s+geo\?: AccountCreateParams\.Address\.Geo;\s+\}\s+export namespace Address \{\s+export interface Geo \{/,
    );
    expect(contentOf(files, 'src/resources/api-keys.ts')).toContain(
      'scopes?: Array<APIKeyCreateResponse.Scope>;',
    );
  });

  it('refuses a both-sided model whose Param form another declared model is named, AddressParam beside Address (TS-2, OD-58)', async () => {
    const configPath = writeConfigVariant(
      '',
      'models: { address: Address }',
      'models: { address: Address, address_param: Merchant }',
    );

    expect((await buildFixture('openapi/models.yaml', configPath)).shapes).toContainEqual(
      expect.objectContaining({
        kind: UnwritableShapeKind.paramVariantTypeNameClash,
        owner: 'F7 (phase 2)',
        description:
          'model Address: its Param form AddressParam is a name another type already has; rename the model or the other type',
      }),
    );
  });

  it('refuses a models-only file whose path a resource file already has', async () => {
    const configPath = writeConfigVariant(
      '',
      '  api_keys:\n',
      '  shared:\n    methods:\n      create: post /api_keys\n  api_keys:\n',
    );

    expect((await buildFixture('openapi/models.yaml', configPath)).shapes).toContainEqual(
      expect.objectContaining({
        kind: UnwritableShapeKind.filePathCollision,
        description:
          'the models of $shared: its file src/resources/shared.ts would replace that of resource shared',
      }),
    );
  });
  it('renames a nested type that a sibling, an ancestor or a built-in type would clash with, and the SDK compiles under strict tsc', async () => {
    const { files, diagnostics } = await buildFixture(
      'clashes/openapi.yaml',
      join(fixtureDirectory, 'clashes', 'stainless.yml'),
    );
    const addressesFile = contentOf(files, 'src/resources/addresses.ts');

    expect(
      diagnostics.filter(({ code }) => code === 'Name/Collision').map(({ message }) => message),
    ).toEqual([
      'The nested type Address.Address would have the name of an ancestor, so it is named Address2.',
      'The nested type AddressCreateParams.Scope would have the name of a sibling, so it is named Scope2.',
      'The nested type AddressCreateParams.Record would have the name of Record, a type name a target writer reserves, so it is named Record2.',
      'The nested type AddressCreateParams.Array would have the name of Array, a type name a target writer reserves, so it is named Array2.',
    ]);
    expect(addressesFile).toContain('address?: Address.Address2;');
    expect(addressesFile).toContain('geo?: Address.Address2.Geo;');
    expect(addressesFile).toContain('scopes?: Array<AddressCreateParams.Scope2>;');
    expect(addressesFile).toContain('record?: AddressCreateParams.Record2;');
    expect(addressesFile).toContain('labels?: Record<string, string>;');
    expect(addressesFile).toContain('array?: AddressCreateParams.Array2;');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('writes an enum model as a union of literals that its users and its generated test share, and the SDK compiles', async () => {
    const { files, shapes } = await buildFixture();
    const cardsFile = contentOf(files, 'src/resources/cards.ts');

    expect(shapes).toEqual([]);
    expect(cardsFile).toContain("export type CardStatus = 'active' | 'frozen' | 'closed';");
    expect(cardsFile).toContain('status?: CardStatus;');
    expect(contentOf(files, 'tests/api-resources/cards.test.ts')).toContain("status: 'active'");
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('imports the model an array model holds, and lists an excluded one it holds as used', async () => {
    const { model } = await buildFixture();
    const card = model.models.find(({ name }) => name === 'Card');
    if (card === undefined) {
      throw new Error('the acme M1 fixture declares Card');
    }
    const arrayOf = (name: string): TypeReference => ({
      kind: TypeReferenceKind.array,
      items: { kind: TypeReferenceKind.model, name, isNullable: false, isEmptyObject: false },
      minItems: null,
      maxItems: null,
      isNullable: false,
      namingOverrides: [],
    });
    const extra = { ...card, name: 'Extra', resourcePath: ['accounts'], properties: [] };
    const extraList = {
      ...card,
      name: 'ExtraList',
      properties: [],
      nonObjectType: arrayOf('Extra'),
    };
    const spare = {
      ...card,
      name: 'Spare',
      properties: [],
      excludedTargets: [typescriptTarget],
    };
    const spareList = { ...extraList, name: 'SpareList', nonObjectType: arrayOf('Spare') };

    const written = await typeScriptWriter.write(
      { ...model, models: [...model.models, extra, extraList] },
      context,
    );
    const shapes = typeScriptWriter.findUnwritableShapes({
      ...model,
      models: [...model.models, spare, spareList],
    });

    expect(contentOf(written, 'src/resources/cards.ts')).toContain(
      "import type { Extra } from './accounts/accounts';",
    );
    expect(contentOf(written, 'src/resources/cards.ts')).toContain(
      'export type ExtraList = Array<Extra>;',
    );
    expect(requireShape(shapes, UnwritableShapeKind.excludedModelUsed).description).toMatch(
      /^model Spare: it is excluded from typescript/,
    );
  });

  it('the acme m1 fixture compiles under the SDK flags and plain strict', async () => {
    const { files } = await buildFixture();

    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });
});

/** The paths of the family-scope SDK: one `post` each, taking and returning an object. */
const familyScopePaths = [
  'messages',
  'batches',
  'beta_messages',
  'beta_batches',
  'accounts',
  'account',
  'cards',
  'card',
  'x_cards',
];

/**
 * The family-scope SDK's resources (M5c): `messages` and `beta.messages` (uncle and nephew) and
 * their `batches` (first cousins once removed) keep one name each, as Anthropic's do; `accounts` and
 * `account` (siblings), and `cards` and `cards.card` (parent and child), are numbered; `cards` and
 * `cards.x.card` (grandparent and grandchild) are not.
 */
const familyScopeResources = [
  'resources:',
  '  messages:',
  '    methods: { create: post /messages }',
  '    subresources:',
  '      batches: { methods: { create: post /batches } }',
  '  beta:',
  '    subresources:',
  '      messages:',
  '        methods: { create: post /beta_messages }',
  '        subresources:',
  '          batches: { methods: { create: post /beta_batches } }',
  '  accounts: { methods: { create: post /accounts } }',
  '  account: { methods: { create: post /account } }',
  '  cards:',
  '    methods: { create: post /cards }',
  '    subresources:',
  '      card: { methods: { create: post /card } }',
  '      x:',
  '        subresources:',
  '          card: { methods: { create: post /x_cards } }',
];

/**
 * Writes the family-scope SDK's spec and config into the scratch directory.
 *
 * @returns the spec's and the config's paths.
 */
function writeFamilyScopeSdk(): [string, string] {
  const specPath = join(temporaryDirectory, 'family-scope.yml');
  const configPath = join(temporaryDirectory, 'family-scope.stainless.yml');
  const objectSchema = '{ type: object, properties: { name: { type: string } } }';
  writeFileSync(
    specPath,
    [
      'openapi: 3.0.3',
      'info: { title: Family scope, version: 1.0.0 }',
      'paths:',
      ...familyScopePaths.flatMap((path) => [
        `  /${path}:`,
        '    post:',
        `      requestBody: { content: { application/json: { schema: ${objectSchema} } } }`,
        `      responses: { '200': { description: OK, content: { application/json: { schema: ${objectSchema} } } } }`,
      ]),
      '',
    ].join('\n'),
  );
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      ...familyScopeResources,
      'targets:',
      '  typescript: { package_name: acme }',
      '',
    ].join('\n'),
  );
  return [specPath, configPath];
}

describe('models and naming: the resource family scope (F7, M5c)', () => {
  it('uncle and nephew, cousins and grandparent and grandchild share a name, siblings and parent and child are numbered, and the SDK compiles under strict tsc', async () => {
    const { files, diagnostics, shapes } = await buildFixture(...writeFamilyScopeSdk());

    expect(shapes).toEqual([]);
    expect(
      diagnostics.filter(({ code }) => code === 'Name/Collision').map(({ message }) => message),
    ).toEqual([
      'The params type of account.create would be named AccountCreateParams, which another inferred type already is, so it is named AccountCreateParams2.',
      'The response type of account.create would be named AccountCreateResponse, which another inferred type already is, so it is named AccountCreateResponse2.',
      'The params type of cards.card.create would be named CardCreateParams, which another inferred type already is, so it is named CardCreateParams2.',
      'The response type of cards.card.create would be named CardCreateResponse, which another inferred type already is, so it is named CardCreateResponse2.',
    ]);
    expect(contentOf(files, 'src/resources/messages/messages.ts')).toContain(
      'export interface MessageCreateParams',
    );
    expect(contentOf(files, 'src/resources/beta/messages/messages.ts')).toContain(
      'export interface MessageCreateParams',
    );
    expect(contentOf(files, 'src/resources/beta/messages/batches.ts')).toContain(
      'export interface BatchCreateParams',
    );
    expect(contentOf(files, 'src/resources/cards/x/card.ts')).toContain(
      'export interface CardCreateParams',
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });
});
