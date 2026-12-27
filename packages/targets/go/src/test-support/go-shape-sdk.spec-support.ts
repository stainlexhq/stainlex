import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';
import type { GoWriter } from '../services/go.writer.js';

/** The repository root, where the seeded Go module cache lives. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The generator version stamped into the written files' headers. */
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/**
 * The Go writer of a shape spec (M18 Go lane A), built once per spec file through the real pipeline.
 *
 * @returns the writer.
 */
export function createShapeWriter(): GoWriter {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  return createGoModule(modelNamingService).goWriter;
}

/**
 * The Go target of a shape spec's config, on one surface: module `example.invalid/petstore-go`,
 * with `enable_v2: true` on v2.
 *
 * @param surface - the surface written.
 * @returns the `targets` block.
 */
export function toShapeGoTarget(surface: GoSurface): string {
  const enableV2 = surface === GoSurface.v2 ? ', enable_v2: true' : '';
  return `targets:\n  go: { package_name: petstore, options: { go_module_path_override: example.invalid/petstore-go${enableV2} } }\n`;
}

/**
 * Builds a spec and config's SDK model in a new temporary directory.
 *
 * @param spec - the OpenAPI document.
 * @param config - the `stainless.yml`.
 * @returns the model.
 */
export async function buildShapeModel(spec: string, config: string): Promise<ISdkModel> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-shape-'));
  writeFileSync(join(directory, 'openapi.yml'), spec);
  writeFileSync(join(directory, 'stainless.yml'), config);
  try {
    return await buildFixtureModel(directory, ['go']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * Writes an SDK model's files, when the writer refuses none of its shapes.
 *
 * @param goWriter - the writer.
 * @param model - the model.
 * @returns the files, or none when a shape is refused.
 */
export async function writeShapeSdk(
  goWriter: GoWriter,
  model: ISdkModel,
): Promise<readonly IOutputFile[]> {
  return goWriter.inspect(model).shapes.length === 0 ? goWriter.write(model, context) : [];
}

/**
 * Writes an SDK and a Go test of its own beside it, then checks it as the build does: gofmt
 * leaves every file unchanged, `go vet` passes, and the test passes, offline from the seeded cache.
 *
 * @param files - the SDK's files.
 * @param testFileName - the test's file name, for example `path_test.go`.
 * @param testSource - the test, in the SDK's external test package.
 * @returns the files gofmt would change, which the caller expects to be none.
 */
export async function checkShapeSdk(
  files: readonly IOutputFile[],
  testFileName: string,
  testSource: string,
): Promise<readonly string[]> {
  requireGoModuleCache(repositoryRoot);
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-go-shape-sdk-'));
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
  writeFileSync(join(directory, testFileName), testSource);
  try {
    const unformatted = listUnformattedGoFiles(new ToolchainService(new EnvService()), directory);
    await runGoOffline(directory, ['vet', './...']);
    await runGoOffline(directory, ['test', '-count=1', '.']);
    return unformatted;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
