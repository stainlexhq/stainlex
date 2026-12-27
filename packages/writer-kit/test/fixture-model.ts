/**
 * Test support of the writer-kit package (not shipped, not under `src/`): builds a fixture's SDK
 * model through the real pipeline. It lives outside `src/` because writer-kit's source may import only
 * the SDK model and diagnostics, and this needs the whole front of the pipeline.
 */
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { resolveFixtureConfigPath } from '../../../test/support/fixture-config-path.mjs';

/**
 * Builds a fixture's SDK model through the real pipeline, so a target is tested against
 * the model the pipeline really produces.
 *
 * @param directory - the fixture's directory, holding `openapi.yml` and `stainless.yml`.
 * @param enabledTargets - the targets the extension scan treats as enabled and generated.
 * @param specFileName - the spec's file name in the directory.
 * @returns the fixture's SDK model.
 */
export async function buildFixtureModel(
  directory: string,
  enabledTargets: readonly string[],
  specFileName = 'openapi.yml',
): Promise<ISdkModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    resolveFixtureConfigPath(directory),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(directory, specFileName)],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error(`the fixture at ${directory} did not load`);
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: {
        enabledTargets: [...enabledTargets],
        generatedTargets: [...enabledTargets],
      },
      reservedTypeNames: [],
    },
    collector,
  );
}
