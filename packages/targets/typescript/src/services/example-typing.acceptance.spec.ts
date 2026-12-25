import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-example-typing-'));

/** The package name the generated tests import, which the strict compile maps to the SDK's entry. */
const packageName = 'acme';

/**
 * A spec whose examples the mock would accept but whose own JSON kind or keys the TypeScript type
 * they are written against refuses, as Cloudflare's spec has them (M2c task 138): query parameters
 * whose example is a number or a boolean for a `string`, or a string for a `boolean`; and body
 * examples holding a key the request type does not write: a `readOnly` key of an inline object and
 * of `Grant`, which is used on both sides of the wire and so has a Param form without it, and a key
 * an open inline object does not declare. `tags`, a map, keeps the keys of its example.
 */
const specYaml = [
  'openapi: 3.1.0',
  'info: { title: Example Typing API, version: 1.0.0 }',
  'paths:',
  '  /tokens:',
  '    get:',
  '      parameters:',
  '        - { name: since, in: query, required: true, schema: { type: string, example: 1689520412000 } }',
  '        - { name: scim, in: query, required: true, schema: { type: string, example: true } }',
  "        - { name: enabled, in: query, required: true, schema: { type: boolean, example: 'true' } }",
  '        - { name: severity, in: query, required: true, schema: { type: array, items: { type: string, enum: [low, moderate, critical] }, example: [moderate, critical] } }',
  '        - { name: zone, in: query, required: true, schema: { type: array, items: { type: string }, example: [z-1] } }',
  "        - { name: after, in: query, required: true, schema: { type: string, format: date-time, example: '2022-01-01T00:00:Z' } }",
  '        - { name: pair, in: query, schema: { type: array, minItems: 2, items: { type: string } } }',
  "        - { name: on, in: query, required: true, schema: { type: string, format: date, example: '2023-02-29' } }",
  "        - { name: leap, in: query, required: true, schema: { type: string, format: date, example: '2024-02-29' } }",
  "        - { name: due, in: query, required: true, schema: { type: string, format: date-time, example: '2022-04-31T00:00:00Z' } }",
  "        - { name: month, in: query, required: true, schema: { type: string, format: date, example: '2023-13-01' } }",
  "        - { name: before, in: query, required: true, schema: { type: string, format: date-time, example: '2024-02-01T00:00:00Z' } }",
  "      responses: { '204': { description: ok } }",
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [policies, grants, label, tags]',
  '              properties:',
  '                policies:',
  '                  type: array',
  '                  items:',
  '                    type: object',
  '                    required: [permission_groups]',
  '                    properties:',
  '                      permission_groups:',
  '                        type: array',
  '                        items:',
  '                          type: object',
  '                          required: [id]',
  '                          properties:',
  '                            id: { type: string }',
  '                            name: { type: string, readOnly: true }',
  "                        example: [{ id: pg-1, name: 'Zone Read' }]",
  '                grants:',
  '                  type: array',
  "                  items: { $ref: '#/components/schemas/Grant' }",
  "                  example: [{ id: gr-1, name: 'Grant Read' }]",
  '                label:',
  '                  type: object',
  '                  required: [id]',
  '                  properties: { id: { type: string } }',
  '                  example: { id: lb-1, colour: red }',
  '                tags:',
  '                  type: object',
  '                  additionalProperties: { type: string }',
  '                  example: { env: prod }',
  "      responses: { '204': { description: ok } }",
  '  /grants:',
  '    get:',
  '      responses:',
  "        '200':",
  '          description: The grant.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Grant' }",
  'components:',
  '  schemas:',
  '    Grant:',
  '      type: object',
  '      required: [id]',
  '      properties:',
  '        id: { type: string }',
  '        name: { type: string, readOnly: true }',
  '',
].join('\n');

/** The config binding every method of the spec. */
const configLines = [
  'organization: { name: acme }',
  'environments: { production: https://api.acme.example }',
  'targets:',
  `  typescript: { package_name: ${packageName} }`,
  'resources:',
  '  tokens:',
  '    models: { grant: Grant }',
  '    methods:',
  '      list: get /tokens',
  '      create: post /tokens',
  '      retrieve_grant: get /grants',
  '',
].join('\n');

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds the spec's SDK model through the real pipeline and writes the SDK, which must have no
 * unwritable shape.
 *
 * @returns the written files.
 */
async function writeSdk(): Promise<readonly IOutputFile[]> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, configLines);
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
    throw new Error('the example typing spec did not load');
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
  expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  return typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/**
 * Reads one generated endpoint test.
 *
 * @param files - the written files.
 * @param resource - the resource the test file is named after.
 * @returns the test file's text.
 */
function readTest(files: readonly IOutputFile[], resource: string): string {
  return (
    files.find((file) => file.path === `tests/api-resources/${resource}.test.ts`)?.content ?? ''
  );
}

describe('a parameter example whose JSON kind is not its TypeScript type (M2c task 138, task 123)', () => {
  it('derives the value instead of writing a number or boolean for a string, or a string for a boolean, and the test compiles', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).toContain("since: 'since'");
    expect(test).toContain("scim: 'scim'");
    expect(test).toContain('enabled: true');
    expect(test).not.toContain('1689520412000');
    expect(test).not.toContain("enabled: 'true'");
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });
});

describe('a query array example of several items, which the SDK sends comma-joined (M2c task 138, task 123)', () => {
  it('derives a one-item value instead, because the mock reads a,b as one item of a form-exploded parameter; a one-item example is kept', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).toContain("severity: ['low']");
    expect(test).not.toContain("'moderate', 'critical'");
    expect(test).toContain("zone: ['z-1']");
  });

  it('leaves out a query list of at least two items, which no comma-joined value satisfies at the mock (task 138 fix 3 review)', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).not.toContain('pair:');
  });
});

describe('a date-time example the mock refuses, which the loose shape check let through (M2c task 138, task 123)', () => {
  it('derives the value for an example with no seconds, and keeps an RFC 3339 one', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).not.toContain('2022-01-01T00:00:Z');
    expect(test).toContain("after: '2024-01-01T00:00:00Z'");
    expect(test).toContain("before: '2024-02-01T00:00:00Z'");
  });

  it('derives the value for a date that does not exist, and keeps a leap day (task 138 fix 3 review)', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).toContain("on: '2024-01-01'");
    expect(test).toContain("leap: '2024-02-29'");
    expect(test).toContain("due: '2024-01-01T00:00:00Z'");
    expect(test).toContain("month: '2024-01-01'");
  });
});

describe('a body example holding a key its request type does not write (M2c task 138, tasks 109 and 123)', () => {
  it('derives the value instead of writing a readOnly key or an undeclared key, keeps a map example, and the test compiles', async () => {
    const files = await writeSdk();
    const test = readTest(files, 'tokens');

    expect(test).not.toContain('Zone Read');
    expect(test).not.toContain('Grant Read');
    expect(test).not.toContain('colour');
    expect(test).toContain("permission_groups: [{ id: 'id' }]");
    expect(test).toContain("tags: { env: 'prod' }");
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });
});
