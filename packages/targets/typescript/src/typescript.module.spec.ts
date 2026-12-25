import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ICasingModel, ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createTypescriptModule } from './typescript.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);
const stubSuffix = 'Stub';

/**
 * A naming service that marks every PascalCase name, so a written name shows which service cased it.
 */
class StubModelNamingService extends ModelNamingService {
  /**
   * @param name - the name to case.
   * @param casing - the casing model.
   * @returns the PascalCase name followed by the stub suffix.
   */
  override toPascalCase(name: string, casing: ICasingModel): string {
    return `${super.toPascalCase(name, casing)}${stubSuffix}`;
  }
}

describe('createTypescriptModule', () => {
  it('cases names with the ModelNamingService it is given', async () => {
    const { yamlSourceService } = createSourcePositionsModule();
    const configModule = createConfigModule(yamlSourceService);
    const openapiModule = createOpenapiModule(
      yamlSourceService,
      new NodeRemoteDocumentFetcher(null),
    );
    const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const configDocument = configModule.configLoaderService.load(
      join(fixtureDirectory, 'stainless.yml'),
      collector,
    );
    const config = configModule.configValidationService.validate(configDocument, collector);
    const spec = await openapiModule.specLoaderService.load(
      {
        specPaths: [join(fixtureDirectory, 'openapi.yml')],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: [],
        configPositions: null,
      },
      collector,
    );
    if (config === null || spec === null) {
      throw new Error('the acme M0 fixture did not load');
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
    const { typeScriptWriter } = createTypescriptModule(new StubModelNamingService());

    const files = await typeScriptWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });

    expect(files.some((file) => file.content.includes(stubSuffix))).toBe(true);
  });

  it('createTypescriptModule returns a driver for typescript', () => {
    const { typeScriptConformanceDriver } = createTypescriptModule(new ModelNamingService());

    expect(typeScriptConformanceDriver.target).toBe('typescript');
  });
});
