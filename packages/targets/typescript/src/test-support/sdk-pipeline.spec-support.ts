import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  type ISdkModel,
  type ISdkModelSource,
  ModelNamingService,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';

import type { TypeScriptWriter } from '../services/typescript.writer.js';
import { createTypescriptModule } from '../typescript.module.js';
import { resolveFixtureConfigPath } from '../../../../../test/support/fixture-config-path.mjs';

const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);

/** The acme M0 fixture, which the package-files and artefacts specs build their model from. */
export const acmeFixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * Builds the TypeScript target writer as the composition root wires it, for the specs of the
 * packages that must not import the target, such as `artefacts`. They reach the target's rules
 * through `typeScriptWriter.languageProfile`, as their production code does.
 *
 * @param namingService - the SDK model's naming service the writer cases names with; a fresh
 *   `ModelNamingService` unless a spec stubs it.
 * @returns the writer, whose `languageProfile` is its own.
 */
export function createTypeScriptWriter(
  namingService: ModelNamingService = new ModelNamingService(),
): TypeScriptWriter {
  return createTypescriptModule(namingService).typeScriptWriter;
}

/** The TypeScript target writer, wired as the composition root wires it. */
export const typeScriptWriter = createTypeScriptWriter(modelNamingService);

/**
 * Builds an SDK model through the real pipeline, shared by the specs that write and build whole
 * SDKs.
 *
 * @param parentDirectory - an existing directory, in which a fresh input directory is made.
 * @param specYaml - the spec.
 * @param configYaml - the config.
 * @returns the SDK model.
 * @throws Error when the spec or the config does not load.
 */
export async function buildModel(
  parentDirectory: string,
  specYaml: string,
  configYaml: string,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(parentDirectory, 'input-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainlex.yml'), configYaml);
  return loadModel(directory, {
    extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
    reservedTypeNames: ['Array', 'Record'],
  });
}

/**
 * Builds a fixture directory's SDK model through the real pipeline, with the TypeScript target's
 * extensions scanned and no reserved type names.
 *
 * @param directory - the fixture's directory, holding `openapi.yml` and `stainlex.yml`.
 * @param enabledTargets - the targets whose extensions are scanned.
 * @returns the SDK model.
 * @throws Error when the fixture does not load.
 */
export function buildFixtureModel(
  directory: string,
  enabledTargets: readonly string[],
): Promise<ISdkModel> {
  return loadModel(directory, {
    extensionScanTargets: {
      enabledTargets: [...enabledTargets],
      generatedTargets: [...enabledTargets],
    },
    reservedTypeNames: [],
  });
}

/**
 * Builds the SDK model of the acme M0 fixture (`test/fixtures/acme/m0`) through the real pipeline,
 * with no target's extensions scanned and no reserved type names, as the artefacts specs build it.
 *
 * @returns the fixture's SDK model.
 * @throws Error when the fixture does not load.
 */
export function buildAcmeFixtureModel(): Promise<ISdkModel> {
  return loadModel(acmeFixtureDirectory, {
    extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
    reservedTypeNames: [],
  });
}

/**
 * Loads `openapi.yml` and `stainlex.yml` from a directory and builds their SDK model.
 *
 * @param directory - the directory holding both files.
 * @param scope - the targets whose extensions are scanned and the type names reserved.
 * @returns the SDK model.
 * @throws Error when the spec or the config does not load.
 */
async function loadModel(
  directory: string,
  scope: Pick<ISdkModelSource, 'extensionScanTargets' | 'reservedTypeNames'>,
): Promise<ISdkModel> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    resolveFixtureConfigPath(directory),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(directory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the spec did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      ...scope,
    },
    collector,
  );
}

/**
 * Writes files below a directory.
 *
 * @param directory - the directory.
 * @param files - the files, at paths relative to it.
 */
export function writeFiles(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    const target = join(directory, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
}

/**
 * Builds a map whose values have a type.
 *
 * @param valueType - the values' type.
 * @returns the map: an object with no properties and that type for its extra properties.
 */
export function mapOf(valueType: TypeReference): TypeReference {
  return {
    kind: TypeReferenceKind.object,
    properties: [],
    additionalProperties: valueType,
    isClosed: false,
    composedModels: [],
    unmergedTypes: [],
    objectConstraints: null,
    isNullable: false,
    description: null,
    isEmptyObject: false,
    nestedName: null,
    namingOverrides: [],
    hasArraySuffix: false,
  };
}
