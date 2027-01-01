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

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-params-field-clash-'));
const packageName = 'acme';
const stubServer = createStubServer();

/**
 * A spec with one body field and one query parameter of the name `devices` (written, TS-3), one
 * such pair beside a path parameter, and the corners still refused: two query parameters of one
 * name, and a query parameter and a header of one name.
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Users API, version: 1.0.0 }',
  'paths:',
  '  /users/revoke:',
  '    post:',
  '      parameters:',
  '        - { name: devices, in: query, schema: { type: boolean } }',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              properties: { devices: { type: boolean }, email: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /users/{account_id}/{user_id}/revoke:',
  '    post:',
  '      parameters:',
  '        - { name: account_id, in: path, required: true, schema: { type: string } }',
  '        - { name: user_id, in: path, required: true, schema: { type: string } }',
  '        - { name: devices, in: query, schema: { type: boolean } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, properties: { devices: { type: boolean } } }',
  "      responses: { '204': { description: ok } }",
  '  /users/renamed:',
  '    post:',
  '      parameters:',
  '        - { name: q, in: query, x-stainless-param: devices, schema: { type: string } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, properties: { devices: { type: string } } }',
  "      responses: { '204': { description: ok } }",
  '  /users/trace:',
  '    get:',
  '      parameters:',
  '        - { name: trace, in: query, schema: { type: string } }',
  '        - { name: trace, in: header, schema: { type: string } }',
  "      responses: { '204': { description: ok } }",
  '  /users/twice:',
  '    get:',
  '      parameters:',
  '        - { name: limit, in: query, schema: { type: integer } }',
  '        - { name: q, in: query, x-stainless-param: limit, schema: { type: integer } }',
  "      responses: { '204': { description: ok } }",
].join('\n');

const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  users:',
  '    methods:',
  '      revoke: post /users/revoke',
  '      revoke_pair: post /users/{account_id}/{user_id}/revoke',
  '      revoke_renamed: post /users/renamed',
];

/** A method of the generated client. */
type GeneratedMethod = (...args: unknown[]) => Promise<unknown>;

/** The part of the generated `src/client.ts` the wire tests import. */
interface IGeneratedClientModule {
  Acme: new (options: { baseURL: string; maxRetries: number }) => {
    users: Record<'revoke' | 'revokePair' | 'revokeRenamed', GeneratedMethod>;
  };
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
 * @param extraMethodLines - lines added under `resources.users.methods:`, indented six spaces.
 * @returns the SDK model.
 */
async function buildModel(extraMethodLines: readonly string[] = []): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, [...configLines, ...extraMethodLines, ''].join('\n'));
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
    throw new Error('the users spec did not load');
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
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/** Lists the descriptions of the `duplicateParamsField` shapes of a model. */
function listDuplicateDescriptions(model: ISdkModel): string[] {
  return typeScriptWriter
    .findUnwritableShapes(model)
    .filter(({ kind }) => kind === UnwritableShapeKind.duplicateParamsField)
    .map(({ description }) => description);
}

describe('a query and a body field of one name (TS-3, F21)', () => {
  it('query devices and body devices write query_devices and body_devices', async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, context);
    const users = contentOf(files, 'src/resources/users.ts').replace(/\s+/g, ' ');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(users).toContain(
      'export interface UserRevokeParams { /** * Query param */ query_devices?: boolean; /** * Body param */ body_devices?: boolean;',
    );
    expect(users).toContain(
      'const { query_devices: queryDevices, body_devices: bodyDevices, ...body } = params ?? {};',
    );
    expect(users).toContain(
      "this._client.post('/users/revoke', { query: { devices: queryDevices }, body: { ...body, devices: bodyDevices }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), })",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('the request has ?devices=true and a body {"devices": false}', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    stubServer.reset(() => ({ body: {} }));
    const generated = await importGeneratedClient<IGeneratedClientModule>(
      files,
      temporaryDirectory,
    );
    const client = new generated.Acme({ baseURL: stubServer.baseUrl, maxRetries: 0 });

    await client.users.revoke({ query_devices: true, body_devices: false, email: 'a@b.c' });
    await client.users.revokePair('u1', {
      account_id: 'a1',
      query_devices: true,
      body_devices: false,
    });

    await client.users.revokeRenamed({ query_devices: 'x', body_devices: 'y' });

    expect(stubServer.received).toEqual([
      {
        method: 'POST',
        url: '/users/revoke?devices=true',
        body: { devices: false, email: 'a@b.c' },
      },
      { method: 'POST', url: '/users/a1/u1/revoke?devices=true', body: { devices: false } },
      { method: 'POST', url: '/users/renamed?q=x', body: { devices: 'y' } },
    ]);
  });

  it('two query fields of one name are still refused', async () => {
    const model = await buildModel(['      twice: get /users/twice']);

    expect(listDuplicateDescriptions(model)).toEqual([
      "method users.twice: parameters limit and q would both be the params field 'limit'",
    ]);
  });

  it('a query parameter and a header of one name are still refused', async () => {
    const model = await buildModel(['      trace: get /users/trace']);

    expect(listDuplicateDescriptions(model)).toEqual([
      "method users.trace: parameters trace and trace would both be the params field 'trace'",
    ]);
  });
});
