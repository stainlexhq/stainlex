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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-readme-spread-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * A spec whose `post /accounts/{account_id}/apps` takes an `anyOf` body of two titled objects beside
 * `account_id`, which the SDK spreads into per-variant params types (CF-M2c 2).
 */
const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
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
  '                  required: [domain]',
  '                  properties: { domain: { type: string }, session: { type: string } }',
  '                - title: Bookmark App',
  '                  type: object',
  '                  required: [url]',
  '                  properties: { url: { type: string } }',
  "      responses: { '204': { description: OK } }",
  '',
].join('\n');

/**
 * Builds the SDK model of the spec with a README example that sets the given params.
 *
 * @param params - the example's params, as a flow mapping.
 * @returns the model, then the codes of the findings the build raised.
 */
async function buildModel(params: string): Promise<[ISdkModel, string[]]> {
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
      '  apps:',
      '    methods:',
      "      create: { endpoint: 'post /accounts/{account_id}/apps', positional_params: [] }",
      'readme:',
      '  example_requests:',
      `    default: { endpoint: 'post /accounts/{account_id}/apps', params: ${params} }`,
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
    throw new Error('the apps spec did not load');
  }
  const model: ISdkModel = sdkModelBuilderService.build(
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
  return [model, collector.list().map(({ code }) => code)];
}

describe('the README example of a method whose body spreads into its variants (F34, CF-M2c 2)', () => {
  it("passes the variant's own fields, raises no MissingParam, and type-checks against the spread params", async () => {
    const [model, codes] = await buildModel('{ account_id: a1, url: https://x.example }');
    const readme = readmeFileService.build(model).content;
    const usage = /```ts\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(codes).not.toContain('ReadmeExample/MissingParam');
    expect(codes).not.toContain('ReadmeExample/UnknownProperty');
    expect(usage).toContain("client.apps.create({ account_id: 'a1', url: 'https://x.example' })");
    expect(
      compileStrictly(
        [...files, { path: 'tests/readme-usage.ts', content: usage }],
        temporaryDirectory,
        'acme',
      ),
    ).toEqual({ status: 0, output: '' });
  });

  it('reports a body field the spread params do not take, and leaves it out of the call', async () => {
    const [model, codes] = await buildModel('{ account_id: a1, body: { url: u } }');

    expect(codes).toContain('ReadmeExample/UnknownProperty');
    expect(readmeFileService.build(model).content).not.toContain('body: { url');
  });
});
