import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
// The strict compile is the target's own spec support: the generated tests and the README snippet
// are checked under the SDK's flags and under plain `strict`.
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-literal-escaping-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** The value the spec documents as an example: a newline, a carriage return, a tab, a backslash, quotes and `${`. */
const exampleValue = '-----BEGIN-----\r\nA\\B \'q\' "d" $' + '{x}\t\u2028-----END-----';

/** The example as a YAML double-quoted scalar, so the spec holds exactly {@link exampleValue}. */
const exampleYaml = JSON.stringify(exampleValue);

const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Acme, version: 1.0.0 }',
  'paths:',
  '  /certificates:',
  '    post:',
  '      requestBody:',
  '        required: true',
  '        content:',
  '          application/json:',
  '            schema:',
  '              type: object',
  '              required: [certificate]',
  `              properties: { certificate: { type: string, example: ${exampleYaml} } }`,
  "      responses: { '204': { description: OK } }",
  '',
].join('\n');

/**
 * Builds the SDK model of the spec, with a README example that sets the same string.
 *
 * @returns the SDK model.
 */
async function buildModel(): Promise<ISdkModel> {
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
      '  certificates:',
      '    methods:',
      "      create: { endpoint: 'post /certificates', positional_params: [] }",
      'readme:',
      '  example_requests:',
      `    default: { endpoint: 'post /certificates', params: { certificate: ${exampleYaml} } }`,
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
    throw new Error('the certificates spec did not load');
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

/**
 * Reads the string literal written after `certificate: ` and evaluates it, so a literal that does not
 * parse or does not hold the original value fails the test.
 *
 * @param source - generated TypeScript.
 * @returns the value the literal denotes.
 */
function readCertificateLiteral(source: string): string {
  const literal = /certificate: ('(?:[^'\\\n]|\\.)*')/.exec(source)?.[1] ?? '';
  return runInNewContext(literal) as string;
}

describe('a spec example with newlines, backslashes and quotes (task 138)', () => {
  it('writes the endpoint test and the README example as strings that compile and round-trip', async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    const endpointTest = files.find(({ path }) => path.startsWith('tests/api-resources/'));
    const readme = readmeFileService.build(model).content;
    const usage = /```ts\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';

    expect(readCertificateLiteral(endpointTest?.content ?? '')).toBe(exampleValue);
    expect(readCertificateLiteral(usage)).toBe(exampleValue);
    expect(
      compileStrictly(
        [...files, { path: 'tests/readme-usage.ts', content: usage }],
        temporaryDirectory,
        'acme',
      ),
    ).toEqual({ status: 0, output: '' });
  });
});
