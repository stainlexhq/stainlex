import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { createHttpSnippetService } from '@stainlex/writer-kit';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-readme-composed-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * A spec whose `post /accounts/{account_id}/apps` takes a body composed with `allOf` of a declared model
 * used on both sides of the wire, which composes another, a declared `oneOf`, and its own field.
 */
const specYaml = `openapi: 3.0.3
info: { title: Acme, version: 1.0.0 }
paths:
  /accounts/{account_id}/apps:
    post:
      parameters: [{ name: account_id, in: path, required: true, schema: { type: string } }]
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - $ref: '#/components/schemas/Payment'
                - type: object
                  required: [kind]
                  properties: { kind: { type: string } }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Base' } } } }
components:
  schemas:
    Audit:
      type: object
      properties: { author: { type: string } }
    Base:
      allOf:
        - $ref: '#/components/schemas/Audit'
        - type: object
          required: [name, id]
          properties: { name: { type: string }, id: { type: string, readOnly: true } }
    Payment:
      oneOf:
        - type: object
          required: [card_number]
          properties: { card_number: { type: string } }
        - type: object
          required: [iban]
          properties: { iban: { type: string } }
`;

/**
 * Builds the SDK model of the spec with a README example that sets the given params.
 *
 * @param params - the example's params, as a flow mapping.
 * @param slotLines - other `example_requests` slots, one per line; none by default.
 * @returns the model, then the messages of the README example findings the build raised.
 */
async function buildModel(
  params: string,
  slotLines: readonly string[] = [],
): Promise<[ISdkModel, string[]]> {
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
      '    models: { audit: Audit, base: Base, payment: Payment }',
      '    methods:',
      '      create: post /accounts/{account_id}/apps',
      'readme:',
      '  example_requests:',
      `    default: { endpoint: 'post /accounts/{account_id}/apps', params: ${params} }`,
      ...slotLines.map((line) => `    ${line}`),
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
  const findings = collector.list().filter(({ code }) => code.startsWith('ReadmeExample/'));
  return [model, findings.map(({ message }) => message)];
}

describe('the README example of a method whose body composes declared models (F34, F7, R-A)', () => {
  it('passes the fields of every composed model and of a oneOf variant, and type-checks', async () => {
    const [model, findings] = await buildModel(
      '{ account_id: a1, kind: web, name: Shop, author: ann, card_number: "42" }',
    );
    const readme = readmeFileService.build(model).content;
    const usage = /```ts\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';
    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(findings).toEqual([]);
    expect(usage).toMatch(
      /client\.apps\.create\('a1', \{\s+kind: 'web',\s+name: 'Shop',\s+author: 'ann',\s+card_number: '42',?\s+\}\)/u,
    );
    expect(
      compileStrictly(
        [...files, { path: 'tests/readme-usage.ts', content: usage }],
        temporaryDirectory,
        'acme',
      ),
    ).toEqual({ status: 0, output: '' });
  });

  it("sends the composed fields in the method's curl snippet too, which reads the same example", async () => {
    const [model] = await buildModel(
      '{ account_id: a1, kind: web, name: Shop, author: ann, card_number: "42" }',
    );
    const apps = model.resources.find(({ name }) => name === 'apps');
    const [method] = apps?.methods ?? [];
    if (method === undefined) {
      throw new Error('no method apps.create');
    }

    const curl = createHttpSnippetService().renderCurl(model, { resourcePath: ['apps'], method });

    for (const field of ['"kind": "web"', '"name": "Shop"', '"author": "ann"']) {
      expect(curl).toContain(field);
    }
    expect(curl).toContain('"card_number": "42"');
  });

  it('takes a file_param naming a composed field for a parameter, so InvalidParameter, never UnknownProperty', async () => {
    const [, findings] = await buildModel('{ account_id: a1, kind: web, name: Shop, iban: GB1 }', [
      'file_uploads: { file_param: name }',
    ]);

    expect(findings).toEqual([
      "The README file_uploads example's file_param name is not a file parameter of create: only a top-level parameter whose type is a file is supported, so the README writes no file.",
    ]);
  });

  it.each([
    ['a composed model', 'iban: GB1', 'name'],
    ['the closest variant of a composed oneOf', 'name: Shop', 'card_number'],
  ])(
    'reports a required field of %s that it leaves out, and drops the example (R-I)',
    async (_part, given, missing) => {
      const [model, findings] = await buildModel(`{ account_id: a1, kind: web, ${given} }`);

      expect(findings).toEqual([
        `The README example gives no ${missing}, which create requires, so the README has no example call.`,
      ]);
      expect(model.readmeExamples).toEqual([]);
    },
  );

  it('still reports a param no composed model declares, and a read-only one, and leaves both out', async () => {
    const [model, findings] = await buildModel(
      '{ account_id: a1, kind: web, name: Shop, iban: GB1, id: b1, colour: red }',
    );

    expect(findings).toEqual([
      'The README example passes id, which Base marks read-only, so it is left out of the call: a caller does not send it.',
      'The README example passes colour, which is not a parameter of create, so it is left out of the call.',
    ]);
    expect(model.readmeExamples[0]?.params).toEqual({
      account_id: 'a1',
      kind: 'web',
      name: 'Shop',
      iban: 'GB1',
    });
  });
});
