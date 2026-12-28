/**
 * Test support of the target-typescript package (not shipped, not under `src/`): the test-value
 * context over the acme M1 fixture's SDK model. It lives outside `src/` because a target's source
 * may import only the SDK model and the writer kit, and this needs the whole front of the pipeline.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { ITestValueContext } from '@stainlex/writer-kit';

import { TypePosition } from '../src/enums/type-position.enum.js';
import { readTypes, testTypePositionService } from '../src/services/test-value.spec-support.js';

const acmeFixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m1/', import.meta.url),
);

/**
 * Builds the SDK model of the acme M1 fixture through the real pipeline, so the declared
 * `CardStatus` enum model is the one the writer sees.
 */
export async function buildContext(): Promise<ITestValueContext> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(acmeFixtureDirectory, 'stainlex.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(acmeFixtureDirectory, 'openapi/models.yaml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the acme M1 fixture did not load');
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
  return {
    includesOptional: true,
    model,
    typeReader: readTypes(testTypePositionService.buildScope(TypePosition.request, model.models)),
    isCoerced: false,
    modelsInProgress: [],
    findings: null,
  };
}
