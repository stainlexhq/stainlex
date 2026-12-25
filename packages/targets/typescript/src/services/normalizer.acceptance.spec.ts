import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';

const fixtureDirectory = new URL(
  '../../../../../test/fixtures/sdk-model/normalizer/',
  import.meta.url,
);
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);

/** The `.stats.yml` line that holds the MD5 of the config file's bytes (D24). */
const configHashLinePattern = /^config_hash: .*$/m;

/**
 * Builds the normalizer fixture's spec with one of its configs and writes its TypeScript SDK.
 *
 * @param configName - the config's file name in the fixture directory.
 * @returns the written files.
 */
async function writeFixture(configName: string): Promise<readonly IOutputFile[]> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    fileURLToPath(new URL(configName, fixtureDirectory)),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [fileURLToPath(new URL('openapi.yml', fixtureDirectory))],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the normalizer fixture did not load with ${configName}`);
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
  return typeScriptWriter.write(model, context);
}

/**
 * Lists each file as its path and contents, with `.stats.yml`'s `config_hash` blanked: two
 * different config files can never share the MD5 of their bytes, and nothing else may differ.
 */
function listComparableFiles(files: readonly IOutputFile[]): string[][] {
  return files.map(({ path, content }) => [
    path,
    path === '.stats.yml' ? content.replace(configHashLinePattern, 'config_hash:') : content,
  ]);
}

/** Finds one written file's contents, failing the test when it is missing. */
function readWritten(files: readonly IOutputFile[], path: string): string {
  const found = files.find((file) => file.path === path);
  if (found === undefined) {
    throw new Error(`nothing was written at ${path}`);
  }
  return found.content;
}

describe('the normalizer editions (F3, F7, D34, D42)', () => {
  it('f3-acceptance-2: 2026-05-06 with settings.normalizer v1 writes output byte-identical to 2026-02-23', async () => {
    const before = await writeFixture('edition-2026-02-23.stainless.yml');
    const keptV1 = await writeFixture('normalizer-v1.stainless.yml');
    const v2 = await writeFixture('normalizer-v2.stainless.yml');

    expect(listComparableFiles(keptV1)).toEqual(listComparableFiles(before));
    expect(listComparableFiles(v2)).not.toEqual(listComparableFiles(before));
  });

  it('v1 writes one inline type per use of the $ref’d non-model schema', async () => {
    const files = await writeFixture('normalizer-v1.stainless.yml');
    const customers = readWritten(files, 'src/resources/customers.ts');

    expect(customers).toContain('shipping_address: Customer.ShippingAddress;');
    expect(customers).toContain('billing_address?: CustomerCreateParams.BillingAddress;');
    expect(files.some(({ path }) => path === 'src/resources/shared.ts')).toBe(false);
  });

  it('v2 writes the shared type once and uses it at both sites, the request site as its Param form (TS-2)', async () => {
    const files = await writeFixture('normalizer-v2.stainless.yml');
    const customers = readWritten(files, 'src/resources/customers.ts');
    const shared = readWritten(files, 'src/resources/shared.ts');

    expect(customers).toContain('shipping_address: Address;');
    expect(customers).toContain('billing_address?: AddressParam;');
    expect(customers).not.toContain('ShippingAddress');
    expect(shared).toContain('export interface Address {');
    expect(shared.match(/export interface Address\b/g)).toHaveLength(1);
  });
});
