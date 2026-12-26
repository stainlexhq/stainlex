import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../test/go-process.js';
import { buildClientCoreModel } from '../../test/fixture-model.js';
import {
  goTestFileSuffix,
  runtimeLayerNames,
  runtimeModulePath,
} from '../constants/go-target.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));
/** What the logs of the four targets show of a secret, which the debug log's Go tests read. */
const logSecretCasesPath = join(repositoryRoot, 'test/fixtures/log-secrets/cases.json');
const toolchain = new ToolchainService(new EnvService());

/**
 * Writes files under a directory.
 *
 * @param directory - the directory.
 * @param files - the files, by their paths from `directory`.
 */
function writeFiles(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

/**
 * Copies one surface's runtime Go tests, and the cases they read, into a written SDK, beside the files they test. They are
 * never shipped, so the writer leaves them out; the module path is the SDK's, as in every runtime
 * file.
 *
 * @param sdkDirectory - the written SDK's root.
 * @param modulePath - the SDK's module path.
 * @param surface - the SDK's surface, whose layers' tests are copied.
 */
function copyRuntimeTests(sdkDirectory: string, modulePath: string, surface: GoSurface): void {
  for (const layerName of runtimeLayerNames[surface]) {
    const layerDirectory = join(runtimeDirectory, layerName);
    const tests = readdirSync(layerDirectory, { recursive: true, withFileTypes: true }).filter(
      (entry) => entry.isFile() && entry.name.endsWith(goTestFileSuffix),
    );
    for (const entry of tests) {
      const source = join(entry.parentPath, entry.name);
      writeFiles(sdkDirectory, [
        {
          path: relative(layerDirectory, source),
          content: readFileSync(source, 'utf8')
            .replace(/\r\n/g, '\n')
            .replaceAll(runtimeModulePath, modulePath),
        },
      ]);
    }
  }
  writeFiles(sdkDirectory, [
    {
      path: 'option/testdata/log-secrets.json',
      content: readFileSync(logSecretCasesPath, 'utf8'),
    },
  ]);
}

describe('the Go runtime, compiled and tested offline (M5 tasks 445, 446 and 453)', () => {
  let root: string;
  let v2Directory: string;
  let v1Directory: string;

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    const { yamlSourceService } = createSourcePositionsModule();
    const { modelNamingService } = createSdkModelModule(
      createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
      createConfigModule(yamlSourceService),
    );
    const { goWriter } = createGoModule(modelNamingService);
    const model = await buildClientCoreModel(repositoryRoot, GoSurface.v2);
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-runtime-'));

    // v2: the whole SDK the writer writes.
    v2Directory = join(root, 'client-core-v2');
    const v2Context = goWriter.buildSdkContext(model, '0.0.0-test');
    writeFiles(
      v2Directory,
      await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    copyRuntimeTests(v2Directory, v2Context.modulePath, GoSurface.v2);

    // v1: the whole SDK the writer writes for the fixture itself, which sets no `enable_v2`, so the
    // writer's own surface selection writes it as v1 (tasks 444, 454, 455 and 461).
    v1Directory = join(root, 'client-core-v1');
    const v1Model = await buildClientCoreModel(repositoryRoot, GoSurface.v1);
    const v1Context = goWriter.buildSdkContext(v1Model, '0.0.0-test');
    writeFiles(
      v1Directory,
      await goWriter.write(v1Model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
    copyRuntimeTests(v1Directory, v1Context.modulePath, GoSurface.v1);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('is gofmt-canonical on both surfaces, tests included', () => {
    expect(listUnformattedGoFiles(toolchain, v2Directory)).toEqual([]);
    expect(listUnformattedGoFiles(toolchain, v1Directory)).toEqual([]);
  });

  it('declares go 1.22 on v1, as O does', () => {
    expect(readFileSync(join(v1Directory, 'go.mod'), 'utf8')).toContain('\ngo 1.22\n');
  });

  it.each([
    ['v2', (): string => v2Directory],
    ['v1', (): string => v1Directory],
  ])(
    'builds and vets on %s',
    { timeout: goColdBuildTimeoutMs },
    async (_surface, resolveDirectory) => {
      await expect(runGoOffline(resolveDirectory(), ['build', './...'])).resolves.toBeTypeOf(
        'string',
      );
      await expect(runGoOffline(resolveDirectory(), ['vet', './...'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it.each([
    ['v2', (): string => v2Directory],
    ['v1', (): string => v1Directory],
  ])(
    'builds on %s with go.sum alone, with no module resolved (GOFLAGS=-mod=readonly)',
    { timeout: goColdBuildTimeoutMs },
    async (_surface, resolveDirectory) => {
      await expect(
        runGoOffline(resolveDirectory(), ['build', './...'], { GOFLAGS: '-mod=readonly' }),
      ).resolves.toBeTypeOf('string');
    },
  );

  it(
    'passes its v2 Go unit tests: retries, debug-log redaction, the param.Opt round trip, respjson metadata, paramutil and ssestream',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const output = await runGoOffline(v2Directory, ['test', '-count=1', '-v', './...']);

      expect(output).toContain('--- PASS: TestOptRoundTripsValueNullAndOmitted');
      expect(output).toContain('--- PASS: TestParamsStructKeepsARawValueUncompacted');
      expect(output).toContain('--- PASS: TestRespjsonFieldsTellNullOmittedInvalidAndExtra');
      expect(output).toContain('--- PASS: TestVariantFromUnion');
      expect(output).toContain('--- PASS: TestStreamDecodesEachEventAndStopsOnABadOne');
      expect(output).toContain('--- PASS: TestRetryDelayUsesRetryAfterSecondsWithNoUpperBound');
      expect(output).toContain('--- PASS: TestRetryDelayFloorsANegativeRetryAfterAtZero');
      expect(output).toContain('--- PASS: TestExecuteMakesThreeAttemptsOnTwoRetries');
      expect(output).toContain('--- PASS: TestLogRequestHidesSensitiveHeadersAndKeepsTheRequest');
      expect(output).not.toContain('--- FAIL');
    },
  );

  it(
    'passes its v1 Go unit tests: the param.Field null, raw and value round trip, and the v1 codecs',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const output = await runGoOffline(v1Directory, ['test', '-count=1', '-v', './...']);

      expect(output).toContain('--- PASS: TestParamFieldRoundTripsNullRawAndValue');
      expect(output).toContain('--- PASS: TestExecuteMakesThreeAttemptsOnTwoRetries');
      expect(output).not.toContain('--- FAIL');
    },
  );
});
