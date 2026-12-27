import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile, IUnwritableShape } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const fixtureRoot = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-derived-test-values-'));

/** One build of a test-values fixture: what the writer cannot write, and what it wrote. */
interface IDerivedValuesBuild {
  /** The shapes the writer listed as unwritable. */
  unwritableShapes: readonly IUnwritableShape[];
  /** The written files; none when a shape is unwritable, because core writes no such target. */
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Builds a fixture of the `sdk-model` fixtures and writes its TypeScript SDK.
 *
 * @param directory - the fixture's directory under `sdk-model`.
 * @returns the unwritable shapes and the written files.
 */
async function buildFixture(directory: string): Promise<IDerivedValuesBuild> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureRoot, directory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureRoot, directory, 'openapi.yml')],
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
    files:
      unwritableShapes.length === 0
        ? await typeScriptWriter.write(model, {
            generatorVersion: '0.0.0-test',
            sdkJson: null,
            dependencyReleases: new Map(),
          })
        : [],
  };
}

/** Writes the fixture once; every test reads the same build. */
const build = buildFixture('derived-test-values');

describe('test values for shapes that were refused (F35, task 500)', () => {
  it('derives a back-reference, a Unicode property, and a uri and an email held to their minimum length, and the test compiles', async () => {
    const { unwritableShapes, files } = await build;
    const test = files.find((file) => file.path === 'tests/api-resources/items.test.ts')?.content;

    expect(unwritableShapes).toEqual([]);
    expect(test).toContain("twin: 'aa-aa',");
    expect(test).toContain("doubled: 'zz',");
    expect(test).toContain("letters: 'A0',");
    expect(test).toContain("homepage: 'https://example.com/aaaaaaaaaa',");
    expect(test).toContain("contact: 'userxxxxxxxx@example.com',");
    expect(compileStrictly(files, temporaryDirectory, 'derivedvalues')).toEqual({
      status: 0,
      output: '',
    });
  });

  it('fills one variant of a declared oneOf a body composes, beside the other fields, and the tests compile (R-H)', async () => {
    const { unwritableShapes, files } = await buildFixture('composed-union-body');
    const test = files.find(
      (file) => file.path === 'tests/api-resources/payments.test.ts',
    )?.content;

    expect(unwritableShapes).toEqual([]);
    expect(compileStrictly(files, temporaryDirectory, 'composedunion')).toEqual({
      status: 0,
      output: '',
    });
    expect(test).toContain("client.payments.create({ card_number: 'card_number', amount: 0 })");
    expect(test).not.toContain('sort_code');
  });

  it('derives a list that two parts of one allOf both declare with the same item type', async () => {
    const { files } = await build;
    const test = files.find((file) => file.path === 'tests/api-resources/items.test.ts')?.content;

    expect(test).toContain("bindings: [{ name: 'name' }, { name: 'name' }]");
  });
});
