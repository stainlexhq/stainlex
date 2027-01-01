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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-compositions-'));

/** One build of the compositions fixture: what the writer cannot write, and what it wrote. */
interface ICompositionBuild {
  /** The shapes the writer listed as unwritable. */
  unwritableShapes: readonly IUnwritableShape[];
  /** The written files; none when a shape is unwritable, because core writes no such target. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the compositions fixture with one of its configs and writes its TypeScript SDK.
 *
 * @param configName - the config's file name.
 * @param directory - the fixture's directory under `sdk-model`.
 * @returns the unwritable shapes and the written files.
 */
async function buildCompositionFixture(
  configName: string,
  directory = 'compositions',
): Promise<ICompositionBuild> {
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

describe('allOf compositions and intersections, written (F7, F21)', () => {
  it('allOf [Base, { id }] declared as Account writes interface Account extends Base { id }', async () => {
    const { unwritableShapes, files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(unwritableShapes).toEqual([]);
    expect(accounts).toContain('export interface Account extends Base {\n  id: string;\n}');
    expect(accounts).toContain('export interface AuditedAccount extends Account, Audit {}');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('an inline allOf of two models writes Base & Audit & { note?: string }', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'export type AccountRetrieveResponse = Base &\n  Audit & {\n    note?: string;\n  };',
    );
  });

  it('oneOf beside properties writes { kind: string } & (CardPayment | BankPayment)', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'export type PaymentChoice = {\n  kind: string;\n} & (CardPayment | BankPayment);',
    );
  });

  it('a model composing a model written as an alias falls back to the & form', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'export type Receipt = PaymentChoice & {\n  /**\n   * The total.\n   */\n  total?: number;\n};',
    );
  });

  it('a body composing Base, which Account also composes, extends BaseParam in its params (TS-2) and sends Base fields in the test', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');
    const test = readWritten(files, 'tests/api-resources/accounts.test.ts');

    expect(accounts).toContain(
      'export interface AccountCreateParams extends BaseParam {\n  nickname?: string;\n}',
    );
    expect(accounts).toContain(
      'create(body: AccountCreateParams, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toContain(
      "return this._client.post('/accounts', { body, ...options, __security: {} });",
    );
    expect(test).toContain("client.accounts.create({ name: 'name' })");
    expect(test).toContain("client.accounts.create({ name: 'name', nickname: 'nickname' })");
  });

  it('writes the & form, never extends, when parts disagree on a property being required, and compiles', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'export type Child = Base & {\n  name?: string;\n\n  tag?: string;\n};',
    );
    expect(accounts).toContain('export type Both = Base & Opt;');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('requires the params argument only when a field is required, so create() compiles', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');
    const test = readWritten(files, 'tests/api-resources/accounts.test.ts');
    const usage = {
      path: 'src/usage.ts',
      content:
        "import Compositions from './index';\n\nconst client = new Compositions({ apiKey: 'key' });\nvoid client.accounts.createOptions();\nvoid client.accounts.createOptions({ extra: 'extra' });\n",
    };

    expect(accounts).toContain('body: AccountCreateOptionsParams | null | undefined = {},');
    expect(accounts).toContain(
      'create(body: AccountCreateParams, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(test).toContain('await client.accounts.createOptions();');
    expect(compileStrictly([...files, usage], temporaryDirectory)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('keeps the descriptions of the properties of an intersection', async () => {
    const { files } = await buildCompositionFixture('stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'export type Receipt = PaymentChoice & {\n  /**\n   * The total.\n   */\n  total?: number;\n};',
    );
  });

  it('writes a query parameter beside a body that only composes models, as the query and the rest', async () => {
    const { unwritableShapes, files } = await buildCompositionFixture('query.stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(unwritableShapes).toEqual([]);
    expect(accounts).toContain('const { limit, ...body } = params ?? {};');
    expect(accounts.replace(/\s+/g, ' ')).toContain(
      "'/lookups', { query: { limit }, body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), __security: {}, }",
    );
    expect(accounts).toContain('/**\n   * Query param\n   */\n  limit?: number;');
    expect(compileStrictly(files, temporaryDirectory, 'compositions')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('writes an allOf beside additionalProperties as Base & { [k: string]: string }, and compiles', async () => {
    const { unwritableShapes, files } = await buildCompositionFixture('additional.stainless.yml');
    const accounts = readWritten(files, 'src/resources/accounts.ts');

    expect(unwritableShapes).toEqual([]);
    expect(accounts).toContain(
      'export type AccountListExtrasResponse = Base & {\n  [k: string]: string;\n};',
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('a conflicting property stays refused, owner F21 (phase 2)', async () => {
    const { unwritableShapes } = await buildCompositionFixture('conflict.stainless.yml');

    expect(unwritableShapes).toEqual([
      {
        kind: UnwritableShapeKind.intersection,
        specPointer: '/components/schemas/ConflictedAccount',
        configKeyPath: null,
        owner: 'F21 (phase 2)',
        description:
          'model ConflictedAccount: property name is declared with different types by Base (string), its own properties (number)',
        userPhrase: 'allOf parts that declare one property with different types are not supported',
      },
    ]);
  });

  it('writes a string for an allOf whose parts are all non-objects, and the test compiles (P5)', async () => {
    const { files } = await buildCompositionFixture('stainless.yml', 'non-object-compositions');
    const test = readWritten(files, 'tests/api-resources/rules.test.ts');

    expect(test).toContain(
      "inline_kind: 'alpha',\n      kind_a: 'alpha',\n      kind_b: 'alpha',\n      pair: 'pair',\n      zone: 'zone',\n",
    );
    expect(test).toContain(
      "client.rules.create({ kind_a: 'alpha', kind_b: 'alpha', pair: 'pair', zone: 'zone' })",
    );
    expect(compileStrictly(files, temporaryDirectory, 'nonobject')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('refuses, in what a test sends, an allOf of scalars that no one value satisfies, but not one composed with an object, array or union part (P5, task 124)', async () => {
    const { unwritableShapes, files } = await buildCompositionFixture(
      'stainless.yml',
      'refused-scalar-compositions',
    );
    const refused = (subject: string, specPointer: string, reason: string): IUnwritableShape => ({
      kind: UnwritableShapeKind.unsatisfiableComposition,
      specPointer,
      configKeyPath: null,
      owner: 'F35 (phase 2)',
      description: `${subject}: ${reason}, so no test value satisfies every part`,
      userPhrase: 'an allOf asks for values no one test value satisfies',
    });
    const model = (name: string, reason: string): IUnwritableShape =>
      refused(`model ${name}`, `/components/schemas/${name}`, reason);

    expect(unwritableShapes).toEqual([
      model('StringAndCount', 'its scalar parts are of different types'),
      model('DisjointKinds', 'its enums and constants share no value'),
      refused(
        'parameter inline_count of method rules.list',
        '/paths/~1rules/get/parameters/5',
        'its scalar parts are of different types',
      ),
    ]);
    expect(files).toEqual([]);
  });

  it('writes the same shapes with their types where only a response or no method holds them (P5)', async () => {
    const { unwritableShapes, files } = await buildCompositionFixture(
      'response-only.stainless.yml',
      'refused-scalar-compositions',
    );
    const rules = readWritten(files, 'src/resources/rules.ts');

    expect(unwritableShapes).toEqual([]);
    expect(rules).toContain('export type ResponseOnly = string & number;');
    expect(rules).toContain('export type Unused = string & Array<string>;');
  });
});
