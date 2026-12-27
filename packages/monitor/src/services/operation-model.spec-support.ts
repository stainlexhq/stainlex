import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';

import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { resolveFixtureConfigPath } from '../../../../test/support/fixture-config-path.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cardsFixture = join(here, '..', '..', '..', '..', 'test', 'fixtures', 'monitor', 'cards');

/**
 * Builds the SDK model and spec of the `cards` monitor fixture through the real pipeline (`cards` and `accounts.cards`).
 *
 * @returns the API model a `call` step reads.
 */
export function buildCardsApiModel(): Promise<IMonitorApiModel> {
  return buildApiModelFrom(cardsFixture);
}

/**
 * Builds the SDK model and spec of a fixture directory holding `stainlex.yml` and `openapi.yml` through the real
 * pipeline.
 *
 * @param fixtureDirectory - the directory.
 * @returns the API model a `call` step reads.
 */
export async function buildApiModelFrom(fixtureDirectory: string): Promise<IMonitorApiModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    resolveFixtureConfigPath(fixtureDirectory),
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
    throw new Error(
      `the fixture did not load: ${collector
        .list()
        .map(({ code }) => code)
        .join(', ')}`,
    );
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
  return { model, spec };
}

/**
 * A step context over the cards API model.
 *
 * @param apiModel - the model to read.
 * @param environment - the process environment the run holds.
 * @returns the context.
 */
export function cardsStepContext(
  apiModel: IMonitorApiModel,
  environment: Readonly<Record<string, string>>,
): IStepContext {
  return {
    scope: {
      builtIns: { baseUrl: 'https://api.cards.invalid' },
      environmentVariables: {},
      checkVariables: { cardId: 'card 1/2' },
      extracted: {},
      environment,
    },
    baseUrl: 'https://api.cards.invalid',
    environmentHeaders: {},
    defaultHeaders: {},
    defaultTimeoutMs: 30000,
    redactionSet: { secrets: [] },
    allowedHosts: [],
    apiModel,
    validatorSource: new AjvCompilingValidatorSource(),
    schemaCache: new Map(),
  };
}
