import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { createSdkModelModule } from '../sdk-model.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/openapi/petstore-swagger2/', import.meta.url),
);
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);

interface IBuildOutcome {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

/**
 * Loads the petstore's config and one of its two spec spellings, and builds the SDK model.
 *
 * @param specFile - `swagger.json` or `openapi3.yaml` under the petstore fixture directory.
 * @returns the model and every diagnostic the load and the build raised.
 */
async function buildPetstore(specFile: string): Promise<IBuildOutcome> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(fixtureDirectory, 'stainlex.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(fixtureDirectory, specFile)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the petstore fixture did not load: ${JSON.stringify(collector.list())}`);
  }
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
  return { model, diagnostics: collector.list() };
}

describe('f1-acceptance-1: the petstore in Swagger 2', () => {
  it('f1-acceptance-1: the petstore Swagger 2 and its OpenAPI 3.0 twin build deep-equal SDK models (specHash aside) and the Swagger run has exactly one OAS/Swagger2Upgraded', async () => {
    const swagger = await buildPetstore('swagger.json');
    const twin = await buildPetstore('openapi3.yaml');

    expect({ ...swagger.model, specHash: '' }).toEqual({ ...twin.model, specHash: '' });
    expect(swagger.model.specHash).not.toBe(twin.model.specHash);
    expect(swagger.model.configuredEndpointCount).toBe(18);
    expect(swagger.model.models.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Pet', 'Order', 'User']),
    );
    expect(swagger.diagnostics.filter(({ code }) => code === 'OAS/Swagger2Upgraded')).toHaveLength(
      1,
    );
    expect(twin.diagnostics.filter(({ code }) => code === 'OAS/Swagger2Upgraded')).toHaveLength(0);
  });
});
