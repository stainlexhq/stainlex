/**
 * Test support of the target-go package (not shipped, not under `src/`): builds a fixture's SDK
 * model, and the client-core SDK context, through the real pipeline. It lives outside `src/` because a target's source may import only
 * the SDK model and the writer kit, and this needs the whole front of the pipeline.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';

import { GoSurface } from '../src/enums/go-surface.enum.js';
import { createGoModule } from '../src/go.module.js';
import type { IGoSdkContext } from '../src/interfaces/i-go-sdk-context.js';
import { resolveFixtureConfigPath } from '../../../../test/support/fixture-config-path.mjs';

/**
 * Builds a fixture's SDK model through the real pipeline, so a target is tested against
 * the model the pipeline really produces.
 *
 * @param directory - the fixture's directory, holding `openapi.yml` and `stainless.yml`.
 * @param enabledTargets - the targets the extension scan treats as enabled and generated.
 * @returns the fixture's SDK model.
 */
export async function buildFixtureModel(
  directory: string,
  enabledTargets: readonly string[],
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
      specPaths: [join(directory, 'openapi.yml')],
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

/**
 * Builds the `client-core` fixture's model on one Go surface. The fixture sets no surface, so the
 * writer's own surface selection picks v1, the default (M5b task 444); for v2 a copy with
 * `enable_v2: true` is built, as the conformance driver's `v2` build variant overlays it (task 461).
 *
 * @param repositoryRoot - the repository's root directory.
 * @param surface - the surface the model selects.
 * @returns the fixture's SDK model.
 */
export async function buildClientCoreModel(
  repositoryRoot: string,
  surface: GoSurface,
): Promise<ISdkModel> {
  const fixtureDirectory = join(repositoryRoot, 'packages/conformance/fixtures/client-core');
  if (surface === GoSurface.v1) {
    return buildFixtureModel(fixtureDirectory, ['go']);
  }
  const copyDirectory = mkdtempSync(join(tmpdir(), 'stainlex-client-core-v2-'));
  try {
    copyFileSync(join(fixtureDirectory, 'openapi.yml'), join(copyDirectory, 'openapi.yml'));
    const config = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8');
    const v2Config = config.replace(
      'go_module_path_override: conformance.invalid/acme-go }',
      'go_module_path_override: conformance.invalid/acme-go, enable_v2: true }',
    );
    if (v2Config === config) {
      throw new Error('client-core/stainless.yml no longer has the go options this helper edits');
    }
    writeFileSync(join(copyDirectory, 'stainless.yml'), v2Config);
    return await buildFixtureModel(copyDirectory, ['go']);
  } finally {
    rmSync(copyDirectory, { recursive: true, force: true });
  }
}

/**
 * Builds the SDK context the Go writer resolves for the `client-core` fixture, so a spec of a
 * single Go service gets a whole, typed context from the real pipeline.
 *
 * @param repositoryRoot - the repository's root directory.
 * @param surface - the surface the fixture selects; v2, as the fixture is written, by default.
 * @returns the fixture's Go SDK context.
 */
export async function buildClientCoreSdkContext(
  repositoryRoot: string,
  surface: GoSurface = GoSurface.v2,
): Promise<IGoSdkContext> {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const model = await buildClientCoreModel(repositoryRoot, surface);
  return createGoModule(modelNamingService).goWriter.buildSdkContext(model, '0.0.0-test');
}

/**
 * The config keys of the `client-core` shapes the Go writer refuses on both surfaces: the client
 * behaviours no pinned Stainless Go SDK shows, owned by phase 3 (M5 task 463, D105). Everything
 * else in the fixture is written.
 */
export const clientCoreRefusedKeys: readonly string[] = [
  'client_settings.opts.acme_version.default',
  'client_settings.opts.region.default',
  'client_settings.opts.region.server_variable',
];
