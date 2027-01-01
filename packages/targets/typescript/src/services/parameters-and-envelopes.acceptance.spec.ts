import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-parameters-envelopes-'));

/** A spec with an enveloped account, a soft-required query parameter and an array body. */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Envelope API, version: 1.0.0 }',
  'paths:',
  '  /accounts/{id}:',
  '    get:',
  '      parameters:',
  '        - { name: id, in: path, required: true, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: The account, in an envelope.',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  '                required: [data]',
  '                properties:',
  "                  data: { $ref: '#/components/schemas/Account' }",
  '  /accounts:',
  '    get:',
  '      parameters:',
  '        - { name: limit, in: query, schema: { type: integer }, x-stainless-soft-required: true }',
  '      responses:',
  "        '200':",
  '          description: The accounts, in an envelope.',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  '                properties:',
  '                  data:',
  '                    type: array',
  "                    items: { $ref: '#/components/schemas/Account' }",
  '  /accounts/odd:',
  '    get:',
  '      responses:',
  "        '200':",
  '          description: An envelope whose property is not an identifier.',
  '          content:',
  '            application/json:',
  '              schema:',
  '                type: object',
  "                required: ['x-y']",
  '                properties:',
  "                  x-y: { $ref: '#/components/schemas/Account' }",
  '  /accounts/kinds:',
  '    get:',
  '      parameters:',
  '        - name: kind',
  '          in: query',
  '          x-stainless-soft-required: true',
  '          schema: { type: string, enum: [checking], x-stainless-const: true }',
  "      responses: { '204': { description: ok } }",
  '  /accounts/batch:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema: { type: array, items: { type: string } }',
  "      responses: { '204': { description: ok } }",
  'components:',
  '  schemas:',
  '    Account:',
  '      type: object',
  '      properties:',
  '        id: { type: string }',
].join('\n');

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the spec's SDK model through the real pipeline, with `unwrap_response_fields: [data]`.
 *
 * @param methodLines - the lines under `resources.accounts.methods:`, indented six spaces.
 * @param settingsLines - further lines under `settings:`, indented two spaces.
 * @returns the SDK model.
 */
async function buildModel(
  methodLines: readonly string[],
  settingsLines: readonly string[] = [],
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'settings:',
      '  unwrap_response_fields: [data]',
      ...settingsLines,
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      '  accounts:',
      '    models: { account: Account }',
      '    methods:',
      ...methodLines,
      '',
    ].join('\n'),
  );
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
    throw new Error('the envelope spec did not load');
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

describe('parameters and envelopes in TypeScript (F6)', () => {
  it('f6-acceptance-5: unwrap_response_fields [data] makes retrieve return Account, and the SDK compiles', async () => {
    const model = await buildModel([
      '      retrieve: get /accounts/{id}',
      '      list: { endpoint: get /accounts, unwrap_response: data }',
    ]);
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'retrieve(id: string, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toMatch(
      /return this\._client\n {6}\.get<\{ data: Account \}>\(`\/accounts\/\$\{encodeURIComponent\(id\)\}`, options\)\n {6}\._thenUnwrap\(\(obj\) => obj\.data\);/,
    );
    expect(accounts).toContain(
      'list(query: AccountListParams, options?: RequestOptions): APIPromise<AccountListResponse | undefined> {',
    );
    expect(accounts).toContain(
      "      .get<{ data?: AccountListResponse }>('/accounts', { query, ...options })\n      ._thenUnwrap((obj) => obj.data);",
    );
    expect(accounts).toContain('export type AccountListResponse = Array<Account>;');
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('writes a soft-required parameter as required in the signature and in the generated test', async () => {
    const model = await buildModel(['      list: get /accounts']);
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toContain('list(query: AccountListParams, options?: RequestOptions)');
    expect(accounts).toMatch(/export interface AccountListParams \{\n {2}limit: number;\n\}/);
    expect(contentOf(files, 'tests/api-resources/accounts.test.ts')).toContain(
      'client.accounts.list({ limit: 0 })',
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('does not expect an optional unwrapped property to be defined in the generated test', async () => {
    const model = await buildModel(['      list: get /accounts']);
    const tests = contentOf(
      await typeScriptWriter.write(model, context),
      'tests/api-resources/accounts.test.ts',
    );

    expect(tests).toContain('await client.accounts.list({ limit: 0 });');
    expect(tests).not.toContain('expect(response).toBeDefined()');
  });

  it('quotes an unwrapped property that is not an identifier, and the SDK compiles', async () => {
    const model = await buildModel([
      "      odd: { endpoint: get /accounts/odd, unwrap_response: 'x-y' }",
    ]);
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toContain('odd(options?: RequestOptions): APIPromise<Account> {');
    expect(accounts).toContain(
      "return this._client.get<{ 'x-y': Account }>('/accounts/odd', options)._thenUnwrap((obj) => obj['x-y']);",
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it('fills a soft-required x-stainless-const parameter in and leaves it out of the signature', async () => {
    const model = await buildModel(['      kinds: get /accounts/kinds']);
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(accounts).toContain('kinds(options?: RequestOptions): APIPromise<void> {');
    expect(accounts).not.toContain('KindsParams');
    expect(accounts.replace(/\s+/g, ' ')).toContain(
      "return this._client.get('/accounts/kinds', { query: { kind: 'checking' }, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('writes a path parameter in the params object under settings.positional_params false', async () => {
    const model = await buildModel(
      ['      retrieve: get /accounts/{id}'],
      ['  positional_params: false'],
    );
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(accounts).toContain(
      'retrieve(params: AccountRetrieveParams, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toContain('const { id } = params;');
    expect(accounts).toMatch(/`\/accounts\/\$\{encodeURIComponent\(id\)\}`/);
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('writes a body that is not an object, and a positional query parameter, as arguments (F6, F19)', async () => {
    const model = await buildModel([
      '      batch: post /accounts/batch',
      '      list: { endpoint: get /accounts, positional_params: [limit] }',
    ]);
    const files = await typeScriptWriter.write(model, context);
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(accounts).toContain(
      'batch(body: Array<string>, options?: RequestOptions): APIPromise<void> {',
    );
    expect(accounts.replace(/\s+/g, ' ')).toContain(
      "return this._client.post('/accounts/batch', { body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]), });",
    );
    expect(accounts).toContain('list(limit: number, options?: RequestOptions)');
    expect(accounts).toContain("'/accounts', { query: { limit }, ...options }");
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });
});
