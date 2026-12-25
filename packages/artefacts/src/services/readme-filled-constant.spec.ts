import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
// The strict compile is the target's own spec support: the README snippet is checked as a
// generated test of the SDK, under the SDK's flags and under plain `strict`.
import { compileStrictly } from '../../../targets/typescript/src/test-support/typescript-compile.spec-support.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const typeScriptWriter = createTypeScriptWriter(modelNamingService);
const { readmeFileService } = createArtefactsModule(
  typeScriptWriter.languageProfile,
  openapiModule.specPointerService,
);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-readme-filled-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** A spec whose `post /tokens` has a required `x-stainless-const` query parameter the SDK fills in. */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /tokens:',
  '    post:',
  '      parameters:',
  '        - { name: api_version, in: query, required: true, schema: { type: string, enum: [v1], x-stainless-const: true } }',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema: { type: object, required: [name], properties: { name: { type: string } } }',
  "      responses: { '204': { description: OK } }",
  '',
].join('\n');

/** The same method with its filled constant in the path, where it would be positional. */
const pathSpecYaml = specYaml
  .replace('  /tokens:', '  /tokens/{api_version}:')
  .replace('in: query, required: true', 'in: path, required: true');

/**
 * Builds the SDK model of the spec with a README example that sets the given params.
 *
 * @param params - the example's params, as a flow mapping.
 * @param isPathConstant - whether the filled constant is a path parameter.
 */
async function buildModel(params: string, isPathConstant = false): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, isPathConstant ? pathSpecYaml : specYaml);
  const endpoint = isPathConstant ? 'post /tokens/{api_version}' : 'post /tokens';
  writeFileSync(
    configPath,
    [
      'organization: { name: acme, docs: https://docs.acme.example }',
      'environments: { production: https://api.acme.example }',
      'resources:',
      '  tokens:',
      '    methods:',
      `      create: ${endpoint}`,
      'readme:',
      '  example_requests:',
      `    default: { endpoint: '${endpoint}', params: ${params} }`,
      'targets:',
      '  typescript: { package_name: acme }',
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
    throw new Error('the tokens spec did not load');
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

describe('the README example of a method with a filled constant (F34, F19)', () => {
  it.each([
    ['leaves it out', '{ name: Jane }', false],
    ['sets it', '{ name: Jane, api_version: v1 }', false],
    ['leaves out a path constant', '{ name: Jane }', true],
  ])(
    'writes a call that type-checks against the SDK when the example %s',
    async (_title, params, isPathConstant) => {
      const model = await buildModel(params, isPathConstant);
      const readme = readmeFileService.build(model).content;
      const usage = /```ts\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';
      const files = await typeScriptWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });

      expect(usage).toContain("client.tokens.create({ name: 'Jane' })");
      expect(
        compileStrictly(
          [...files, { path: 'tests/readme-usage.ts', content: usage }],
          temporaryDirectory,
          'acme',
        ),
      ).toEqual({ status: 0, output: '' });
    },
  );
});
