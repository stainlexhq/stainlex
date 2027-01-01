import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { createStubServer, importGeneratedClient } from './stub-server.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-whole-body-'));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A spec whose methods send a whole non-object body beside a path params field, the shapes of
 * CF-M2c 1 and 2 (`typescript-output-observed.md`): an array body beside `account_id`, and an
 * `anyOf` body of two titled objects beside `account_id`.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Accounts API, version: 1.0.0 }',
  'paths:',
  '  /accounts/{account_id}/policies/{policy_id}/excludes:',
  '    put:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '        - { name: policy_id, in: path, required: true, schema: { type: string } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  "            schema: { type: array, description: The excludes to set., items: { $ref: '#/components/schemas/Exclude' } }",
  "      responses: { '204': { description: ok } }",
  '  /accounts/{account_id}/apps:',
  '    post:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              anyOf:',
  '                - title: Self Hosted App',
  '                  type: object',
  '                  required: [domain, type]',
  '                  properties:',
  '                    domain: { type: string }',
  '                    type: { type: string, enum: [self_hosted] }',
  '                    session: { type: string }',
  '                    policy: { type: object, properties: { name: { type: string } } }',
  "                    exclude: { $ref: '#/components/schemas/Exclude' }",
  '                - title: Bookmark App',
  '                  type: object',
  '                  required: [type]',
  '                  properties:',
  '                    type: { type: string, enum: [bookmark] }',
  '                    url: { type: string }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/{account_id}/tags:',
  '    put:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '        - { name: dry_run, in: query, schema: { type: boolean } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              oneOf:',
  '                - { title: Named Tag, type: object, properties: { name: { type: string } } }',
  '                - { title: Coded Tag, type: object, properties: { code: { type: integer } } }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/{account_id}/labels:',
  '    put:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              oneOf:',
  '                - { title: Named Label, type: object, properties: { name: { type: string } } }',
  '                - { title: Coded Label, type: object, properties: { code: { type: integer } } }',
  "      responses: { '204': { description: ok } }",
  '  /tenants/excludes:',
  '    put:',
  '      parameters:',
  '        - { name: x-tenant, in: header, required: true, schema: { type: string } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  "            schema: { type: array, items: { $ref: '#/components/schemas/Exclude' } }",
  "      responses: { '204': { description: ok } }",
  '  /apps/{body}/clone:',
  '    post:',
  '      parameters:',
  '        - { name: body, in: path, required: true, schema: { type: string } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              anyOf:',
  '                - { title: Full Clone, type: object, properties: { deep: { type: boolean } } }',
  '                - { title: Shallow Clone, type: object, properties: { name: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  'components:',
  '  schemas:',
  '    Exclude:',
  '      type: object',
  '      required: [address]',
  '      properties:',
  '        address: { type: string }',
  '        description: { type: string }',
].join('\n');

/** The config binding both methods; `create` keeps `account_id` in params, as CF-M2c 2 does. */
const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  policies:',
  '    models: { exclude: Exclude }',
  '    methods:',
  '      update_excludes: put /accounts/{account_id}/policies/{policy_id}/excludes',
  '  apps:',
  '    methods:',
  "      create: { endpoint: 'post /accounts/{account_id}/apps', positional_params: [] }",
  '  tags:',
  '    methods:',
  "      replace: { endpoint: 'put /accounts/{account_id}/tags', positional_params: [] }",
  "      replace_named: { endpoint: 'put /accounts/{account_id}/policies/{policy_id}/excludes', body_param_name: excludes }",
  '  labels:',
  '    methods:',
  "      replace: { endpoint: 'put /accounts/{account_id}/labels', positional_params: [] }",
  '  tenants:',
  '    methods:',
  '      update_excludes: put /tenants/excludes',
];

const stubServer = createStubServer();

/** A method of the generated client. */
type GeneratedMethod = (...args: unknown[]) => Promise<unknown>;

/** The generated client, as the wire tests reach its resources. */
interface IGeneratedClient {
  policies: Record<'updateExcludes', GeneratedMethod>;
  apps: Record<'create', GeneratedMethod>;
  tags: Record<'replace' | 'replaceNamed', GeneratedMethod>;
  labels: Record<'replace', GeneratedMethod>;
  tenants: Record<'updateExcludes', GeneratedMethod>;
}

/** The part of the generated `src/client.ts` the wire tests import. */
interface IGeneratedClientModule {
  Acme: new (options: { baseURL: string; maxRetries: number }) => IGeneratedClient;
}

beforeAll(async () => {
  await stubServer.start();
});

afterAll(async () => {
  await stubServer.stop();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the spec's SDK model through the real pipeline.
 *
 * @param extraLines - config lines added at the end, under `resources:`.
 * @returns the SDK model.
 */
async function buildModel(extraLines: readonly string[] = []): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, [...configLines, ...extraLines, ''].join('\n'));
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
    throw new Error('the accounts spec did not load');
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

/** Finds one output file's content by path. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(
      `${path} was not written: ${files.map(({ path: written }) => written).join(', ')}`,
    );
  }
  return file.content;
}

/** Builds and writes the SDK, and returns a client pointed at the stub server. */
async function startClient(): Promise<IGeneratedClient> {
  const files = await typeScriptWriter.write(await buildModel(), context);
  stubServer.reset(() => ({ body: {} }));
  const generated = await importGeneratedClient<IGeneratedClientModule>(files, temporaryDirectory);
  return new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });
}

describe('a whole non-object body beside other params in TypeScript (M2-Q30, CF-M2c 1 and 2)', () => {
  it('refuses nothing, and the SDK and its tests compile strictly', async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, context);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('an array body beside account_id writes body: Array<Exclude>, its schema description left out of the bare Body param doc (CF-M2c 7; no TypeScript pin documents a whole body)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const policies = contentOf(files, 'src/resources/policies.ts');

    expect(policies).toMatch(
      /updateExcludes\(\s*policyID: string,\s*params: PolicyUpdateExcludesParams,\s*options\?: RequestOptions,\s*\): APIPromise<void> \{/,
    );
    expect(policies).toContain('const { account_id: accountID, body } = params;');
    expect(policies).toMatch(
      /export interface PolicyUpdateExcludesParams \{\n {2}\/\*\*\n {3}\* Path param\n {3}\*\/\n {2}account_id: string;\n\n {2}\/\*\*\n {3}\* Body param\n {3}\*\/\n {2}body: Array<Exclude>;\n\}/,
    );
    expect(contentOf(files, 'tests/api-resources/policies.test.ts')).toMatch(
      /updateExcludes\('policy_id', \{\s*account_id: 'account_id',\s*body: \[\{ address: 'address'/,
    );
  });

  it('sends the array as the body', async () => {
    const client = await startClient();

    await client.policies.updateExcludes('p1', {
      account_id: 'a1',
      body: [{ address: '192.0.2.0/24' }],
    });

    expect(stubServer.received).toEqual([
      {
        method: 'PUT',
        url: '/accounts/a1/policies/p1/excludes',
        body: [{ address: '192.0.2.0/24' }],
      },
    ]);
  });

  it('an anyOf body beside account_id writes a union of per-variant params interfaces', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const apps = contentOf(files, 'src/resources/apps.ts');

    expect(apps).toContain(
      'export type AppCreateParams = AppCreateParams.SelfHostedApp | AppCreateParams.BookmarkApp;',
    );
    expect(apps).toContain('export declare namespace AppCreateParams {');
    expect(apps).toMatch(
      /export interface SelfHostedApp \{\n {4}\/\*\*\n {5}\* Body param\n {5}\*\/\n {4}domain: string;\n\n {4}\/\*\*\n {5}\* Body param\n {5}\*\/\n {4}type: 'self_hosted';\n\n {4}\/\*\*\n {5}\* Path param\n {5}\*\/\n {4}account_id: string;\n\n {4}\/\*\*\n {5}\* Body param\n {5}\*\/\n {4}exclude\?: Exclude;\n\n {4}\/\*\*\n {5}\* Body param\n {5}\*\/\n {4}policy\?: AppCreateParams\.SelfHostedApp\.Policy;\n\n {4}\/\*\*\n {5}\* Body param\n {5}\*\/\n {4}session\?: string;\n {2}\}/,
    );
    expect(apps).toMatch(/export namespace SelfHostedApp \{\n {4}export interface Policy \{/);
    expect(apps).toContain('const { account_id: accountID, ...body } = params;');
    expect(contentOf(files, 'tests/api-resources/apps.test.ts')).not.toContain('body:');
  });

  it('the chosen variant is sent without account_id', async () => {
    const client = await startClient();

    await client.apps.create({ account_id: 'a1', type: 'bookmark', url: 'https://x.example' });

    expect(stubServer.received).toEqual([
      {
        method: 'POST',
        url: '/accounts/a1/apps',
        body: { type: 'bookmark', url: 'https://x.example' },
      },
    ]);
  });

  it('a body named by body_param_name is bound to that local and sent as the body', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const tags = contentOf(files, 'src/resources/tags.ts');
    const client = await startClient();

    await client.tags.replaceNamed('p1', { account_id: 'a1', excludes: [{ address: 'x' }] });

    expect(tags).toContain('const { account_id: accountID, excludes } = params;');
    expect(tags.replace(/\s+/g, ' ')).toContain(
      "{ body: excludes, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]) }",
    );
    expect(stubServer.received).toEqual([
      { method: 'PUT', url: '/accounts/a1/policies/p1/excludes', body: [{ address: 'x' }] },
    ]);
  });

  it('a oneOf body beside a query field stays one body field, sent whole (UNCONFIRMED)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const tags = contentOf(files, 'src/resources/tags.ts');
    const client = await startClient();

    await client.tags.replace({ account_id: 'a1', dry_run: true, body: { name: 'n' } });

    expect(tags).toMatch(/body: TagReplaceParams\.NamedTag \| TagReplaceParams\.CodedTag;/);
    expect(tags).toContain('const { account_id: accountID, dry_run: dryRun, body } = params;');
    expect(stubServer.received).toEqual([
      { method: 'PUT', url: '/accounts/a1/tags?dry_run=true', body: { name: 'n' } },
    ]);
  });

  it('a oneOf body beside account_id stays one body field: no spread oneOf was observed', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const labels = contentOf(files, 'src/resources/labels.ts');
    const client = await startClient();

    await client.labels.replace({ account_id: 'a1', body: { code: 7 } });

    expect(labels).toMatch(
      /body: LabelReplaceParams\.NamedLabel \| LabelReplaceParams\.CodedLabel;/,
    );
    expect(labels).toContain('const { account_id: accountID, body } = params;');
    expect(stubServer.received).toEqual([
      { method: 'PUT', url: '/accounts/a1/labels', body: { code: 7 } },
    ]);
  });

  it('an array body beside a header field is a params field too, and both are sent (UNCONFIRMED trigger)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const tenants = contentOf(files, 'src/resources/tenants.ts');
    const client = await startClient();

    await client.tenants.updateExcludes({ 'x-tenant': 't1', body: [{ address: 'x' }] });

    expect(tenants).toMatch(/const \{ 'x-tenant': xTenant, body \} = params;/);
    expect(stubServer.received).toEqual([
      { method: 'PUT', url: '/tenants/excludes', body: [{ address: 'x' }] },
    ]);
    expect(stubServer.receivedHeaders[0]).toMatchObject({ 'x-tenant': 't1' });
  });

  it('refuses a path field whose local is body beside a spread body, which declares the ...body rest', async () => {
    const model = await buildModel([
      '  clones:',
      '    methods:',
      "      create: { endpoint: 'post /apps/{body}/clone', positional_params: [], body_param_name: payload }",
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.unsafeLocalName,
      ),
    ).toMatchObject({
      description:
        "method clones.create: parameter body would be the local 'body', which is reserved or already used in the method",
    });
  });
});
