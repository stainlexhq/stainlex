import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';

import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import { createSdkModelModule } from '../sdk-model.module.js';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);

/** One SDK-model build of an inline spec and config. */
export interface IInlineBuild {
  /** The SDK model. */
  model: ISdkModel;
  /** Every finding of the load and the build. */
  diagnostics: readonly IDiagnostic[];
  /** How long the model build took in milliseconds, without the load of the spec and the config. */
  elapsedMs: number;
}

/**
 * Builds the SDK model of a spec and a config written inline, through the real pipeline, for the
 * specs that test what one build produces.
 *
 * @param specYaml - the whole spec.
 * @param configYaml - the whole config.
 * @param generatedTargets - the targets with a writer; `typescript` unless a spec says otherwise.
 * @returns the model and every finding.
 */
export async function buildInlineSdkModel(
  specYaml: string,
  configYaml: string,
  generatedTargets: readonly string[] = ['typescript'],
): Promise<IInlineBuild> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-sdk-model-build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(configPath, configYaml);
  try {
    return await buildFromFiles(specPath, configPath, generatedTargets);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Builds the SDK model of a spec and a config on disk.
 *
 * @param specPath - the spec's path.
 * @param configPath - the config's path.
 * @param generatedTargets - the targets with a writer.
 * @returns the model and every finding.
 */
async function buildFromFiles(
  specPath: string,
  configPath: string,
  generatedTargets: readonly string[],
): Promise<IInlineBuild> {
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
    const findings = collector.list().map(({ code, message }) => `${code}: ${message}`);
    throw new Error(`the inline spec or config did not load: ${findings.join('; ')}`);
  }
  const start = performance.now();
  const model = sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
  const elapsedMs = performance.now() - start;
  return { model, diagnostics: collector.list(), elapsedMs };
}
