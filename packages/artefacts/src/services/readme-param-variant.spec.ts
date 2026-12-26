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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-readme-param-variant-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * A spec whose `post /rules` sends and returns `Rule`, so `Rule` is used on both sides of the wire
 * and its required `readOnly` id is left out of `RuleParam` (TS-2, OD-6).
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /rules:',
  '    post:',
  '      requestBody:',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [rule]',
  "              properties: { rule: { $ref: '#/components/schemas/Rule' } }",
  '      responses:',
  "        '200':",
  '          description: OK',
  "          content: { application/json: { schema: { $ref: '#/components/schemas/Rule' } } }",
  'components:',
  '  schemas:',
  '    Rule:',
  '      type: object',
  '      required: [id, name]',
  '      properties:',
  '        id: { type: string, readOnly: true }',
  '        name: { type: string }',
  '',
].join('\n');

/**
 * Builds the SDK model of the spec with a README example that sets the given params.
 *
 * @param params - the example's params, as a flow mapping.
 */
async function buildModel(params: string): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme, docs: https://docs.acme.example }',
      'environments: { production: https://api.acme.example }',
      'resources:',
      '  rules:',
      '    models: { rule: Rule }',
      '    methods:',
      '      create: post /rules',
      'readme:',
      '  example_requests:',
      `    default: { endpoint: 'post /rules', params: ${params} }`,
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
    throw new Error('the rules spec did not load');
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

describe('the README example of a method whose body holds a both-sided model (F34; TS-2)', () => {
  it('writes a call that leaves out the required readOnly id and type-checks against RuleParam', async () => {
    const model = await buildModel('{ rule: { name: Jane } }');
    const readme = readmeFileService.build(model).content;
    const usage = /```ts\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(usage).toContain("client.rules.create({ rule: { name: 'Jane' } })");
    expect(
      compileStrictly(
        [...files, { path: 'tests/readme-usage.ts', content: usage }],
        temporaryDirectory,
        'acme',
      ),
    ).toEqual({ status: 0, output: '' });
  });
});
