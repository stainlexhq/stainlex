import { execFile } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';

import { createConfigModule } from '@stainlex/config';
import { EnvService, ToolchainService } from '@stainlex/core';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel, type ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { type IConformanceBuildVariant, ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goConformanceBuildVariants } from '../../packages/targets/go/src/constants/go-conformance-driver.constant.js';
import {
  createGoModule,
  type GoConformanceDriver,
  goTarget,
} from '../../packages/targets/go/src/index.js';
import { buildFixtureModel } from '../../packages/targets/go/test/fixture-model.js';
import { planGoSeed, requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { listUnformattedGoFiles } from '../support/gofmt-check.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runTool } from './e2e-support.js';

/**
 * M5b gate 468, end to end: `go vet`, `go build` and `gofmt` over every conformance fixture SDK the
 * Go writer writes, on both surfaces (`f23-acceptance-4`), and the conformance run on the
 * `go.mod` floor's Go, 1.22.12 (`f23-acceptance-1 (matrix)`).
 *
 * @remarks
 * - **A fixture "builds for Go"** when `GoWriter.inspect` refuses none of its shapes: the build
 *   then writes an SDK, as `ConformanceFixtureService` does for a scenario that expects one. The
 *   staging is that service's overlay: `package_name: acme` and the driver's module path default
 *   when the fixture sets none, and `enable_v2: true` for v2. Which fixtures are written is pinned
 *   in `writtenFixtureNames`, so a change to what the writer refuses shows here.
 * - `go vet ./...` and `go build ./...` run offline from the seeded module proxy on the `go` on
 *   `PATH`, and must exit 0 with an empty stderr; `gofmt -s -l` must list no file.
 * - **The matrix** runs `m5-go-conformance.e2e.spec.ts` in its own Vitest process with
 *   `STAINLEX_MATRIX_GO=1.22.12`, which becomes `GOTOOLCHAIN=go1.22.12` read from the seeded
 *   toolchain module. That spec runs v2 and then v1 and carries the 0 `fail` and the exact
 *   `notWritten`, `divergence`, `notApplicable` and `exceptedRows` lists of 463 and 464, so exit 0
 *   means the same lists on 1.22.
 */

/** The Go version of the matrix's floor cell: the patch release of the default `go 1.22` directive. */
const floorGoVersion = '1.22.12';

/** How long the 1.22.12 conformance run may take: the 1.27.3 run's limit, on a cold toolchain. */
const matrixTimeoutMs = 3_600_000;

/** How long one fixture's `go vet` and `go build` may take on a cold Go build cache. */
const goCommandTimeoutMs = 600_000;

/** The conformance fixtures' directory. */
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');

/** The conformance spec the matrix cell runs. */
const conformanceSpecPath = 'test/e2e/m5-go-conformance.e2e.spec.ts';

/** Every conformance fixture, by its directory name. */
const fixtureNames: readonly string[] = readdirSync(fixturesDirectory).sort();

/**
 * The fixtures the Go writer writes an SDK for on both surfaces, by `<fixture>@<variant>`.
 * Added at M18's first full CI run (2026-12-24): `pagination` and `pagination-cursor` (fixtures no
 * scenario uses), written since M18's pagination tasks (1381, 1389 to 1398) lifted the last pagination
 * refusals; `parameters`, whose scenarios pass since tasks 1330, 1331, 1334, 1335 and 1420; and
 * `serialisation-whole-body` on v2 since task 1425 (a list body with no `body_param_name`, ruling R37),
 * which v1 still refuses.
 */
const writtenFixtureNames: readonly string[] = [
  'auth-legacy@v1',
  'auth-legacy@v2',
  'auth-oauth@v1',
  'auth-oauth@v2',
  'auth@v1',
  'auth@v2',
  'basic@v1',
  'basic@v2',
  'browser-dangerous-allow@v1',
  'browser-dangerous-allow@v2',
  'browser@v1',
  'browser@v2',
  'client-core-static@v1',
  'client-core-static@v2',
  'json-media-types@v1',
  'json-media-types@v2',
  'log-secret-fields@v1',
  'log-secret-fields@v2',
  'mcp-oauth@v1',
  'mcp-oauth@v2',
  'mcp@v1',
  'mcp@v2',
  'pagination-body-cursor@v1',
  'pagination-body-cursor@v2',
  'pagination-continue-on-empty@v1',
  'pagination-continue-on-empty@v2',
  'pagination-cursor-header@v1',
  'pagination-cursor-header@v2',
  'pagination-cursor-id@v1',
  'pagination-cursor-id@v2',
  'pagination-cursor-page@v1',
  'pagination-cursor-page@v2',
  'pagination-cursor-url-header@v1',
  'pagination-cursor-url-header@v2',
  'pagination-cursor-url@v1',
  'pagination-cursor-url@v2',
  'pagination-cursor@v1',
  'pagination-cursor@v2',
  'pagination-fake-page-array@v1',
  'pagination-fake-page-array@v2',
  'pagination-fake-page@v1',
  'pagination-fake-page@v2',
  'pagination-nested@v1',
  'pagination-nested@v2',
  'pagination-offset-no-total@v1',
  'pagination-offset-no-total@v2',
  'pagination-offset@v1',
  'pagination-offset@v2',
  'pagination-page-number-no-fields@v1',
  'pagination-page-number-no-fields@v2',
  'pagination-page-number@v1',
  'pagination-page-number@v2',
  'pagination-single@v1',
  'pagination-single@v2',
  'pagination@v1',
  'pagination@v2',
  'parameters@v1',
  'parameters@v2',
  'serialisation-whole-body@v2',
  'streaming-default@v2',
  'streaming-handlers@v2',
  'streaming-jsonl@v2',
  'streaming@v2',
];

const scratchRoot = resolveSuiteScratchRoot('m5-go-checks');
const toolchain = new ToolchainService(new EnvService());
const yamlEditService = new YamlEditService();
const execFileText = promisify(execFile);

/**
 * Stages a fixture as the conformance overlay does and builds its SDK model.
 *
 * @remarks
 * `ConformanceFixtureService.overlayConfig` is private to `@stainlex/core` and the service is not
 * exported, so it cannot be called from here. Its inputs are reused instead: the Go driver's own
 * `fixtureOverlayDefault` (the module path default and when it applies) and the build variant's
 * `targetOptions`. Only the `package_name: acme` overlay, a private constant of the service, is
 * repeated.
 *
 * @param fixture - the fixture's directory name.
 * @param buildVariant - the Go build variant, `v1` or `v2`.
 * @param goConformanceDriver - the driver whose overlay default applies.
 * @param stagedDirectory - an empty scratch directory to stage the copy in.
 * @returns the fixture's SDK model.
 */
async function buildStagedModel(
  fixture: string,
  buildVariant: IConformanceBuildVariant,
  goConformanceDriver: GoConformanceDriver,
  stagedDirectory: string,
): Promise<ISdkModel> {
  cpSync(join(fixturesDirectory, fixture), stagedDirectory, { recursive: true });
  const configPath = join(stagedDirectory, 'stainless.yml');
  const originalConfig = readFileSync(configPath, 'utf8');
  const targetSegments = ['targets', goTarget];
  let config = yamlEditService.hasIn(originalConfig, [...targetSegments, 'package_name'])
    ? originalConfig
    : yamlEditService.setIn(originalConfig, [...targetSegments, 'package_name'], 'acme');
  const overlayDefault = goConformanceDriver.fixtureOverlayDefault(fixture);
  if (
    !overlayDefault.unlessSet.some((path) =>
      yamlEditService.hasIn(originalConfig, [...targetSegments, ...path]),
    )
  ) {
    config = yamlEditService.setIn(
      config,
      [...targetSegments, ...overlayDefault.keyPath],
      overlayDefault.value,
    );
  }
  for (const [option, value] of Object.entries(buildVariant.targetOptions)) {
    config = yamlEditService.setIn(config, [...targetSegments, 'options', option], value);
  }
  writeFileSync(configPath, config);
  return buildFixtureModel(stagedDirectory, [goTarget]);
}

/**
 * Builds the naming service the Go module takes, through the real pipeline's modules.
 *
 * @returns the model naming service.
 */
function createModelNamingService(): ModelNamingService {
  const { yamlSourceService } = createSourcePositionsModule();
  return createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  ).modelNamingService;
}

describe('M5b gate 468: Go vet, build, gofmt and the 1.22 matrix', () => {
  const { goWriter, goConformanceDriver } = createGoModule(createModelNamingService());

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  describe.each(goConformanceBuildVariants)('$name', (buildVariant) => {
    it.each(fixtureNames)(
      'f23-acceptance-4: %s, when written, vets, builds and is gofmt-canonical',
      async (fixture) => {
        const stagedDirectory = mkdtempSync(
          join(scratchRoot, `${fixture}-${buildVariant.name}-source-`),
        );
        const model = await buildStagedModel(
          fixture,
          buildVariant,
          goConformanceDriver,
          stagedDirectory,
        );
        if (goWriter.inspect(model).shapes.length > 0) {
          return;
        }
        const sdkDirectory = mkdtempSync(join(scratchRoot, `${fixture}-${buildVariant.name}-sdk-`));
        for (const file of await goWriter.write(model, {
          generatorVersion: '0.0.0-test',
          sdkJson: null,
          dependencyReleases: new Map(),
        })) {
          mkdirSync(dirname(join(sdkDirectory, file.path)), { recursive: true });
          writeFileSync(join(sdkDirectory, file.path), file.content);
        }
        const environment = planGoSeed(repositoryRoot).offlineEnv;
        const goExecutable = toolchain.resolve(ToolchainKind.go);

        for (const args of [
          ['vet', './...'],
          ['build', './...'],
        ]) {
          const outcome = await runTool(goExecutable, args, sdkDirectory, environment);
          expect({ args, exitCode: outcome.exitCode, stderr: outcome.stderr }).toEqual({
            args,
            exitCode: 0,
            stderr: '',
          });
        }
        expect(listUnformattedGoFiles(toolchain, sdkDirectory)).toEqual([]);
      },
      goCommandTimeoutMs,
    );
  });

  it(
    'f23-acceptance-4: the fixtures checked are exactly the ones the writer writes',
    async () => {
      const writtenCells: string[] = [];
      for (const buildVariant of goConformanceBuildVariants) {
        for (const fixture of fixtureNames) {
          const stagedDirectory = mkdtempSync(
            join(scratchRoot, `${fixture}-${buildVariant.name}-pin-`),
          );
          const model = await buildStagedModel(
            fixture,
            buildVariant,
            goConformanceDriver,
            stagedDirectory,
          );
          if (goWriter.inspect(model).shapes.length === 0) {
            writtenCells.push(`${fixture}@${buildVariant.name}`);
          }
        }
      }

      expect(writtenCells.sort()).toEqual([...writtenFixtureNames]);
    },
    goCommandTimeoutMs,
  );

  it(
    `f23-acceptance-1 (matrix): conformance on Go ${floorGoVersion}, v2 and v1, has 0 fail and the same exception lists as 463 and 464`,
    async () => {
      requireGoModuleCache(repositoryRoot);
      const matrixEnvironment = {
        ...planGoSeed(repositoryRoot).offlineEnv,
        GOTOOLCHAIN: `go${floorGoVersion}`,
      };
      // The toolchain the cell names must be the one that runs, read from the seeded module cache.
      const goVersion = await runTool(
        toolchain.resolve(ToolchainKind.go),
        ['version'],
        repositoryRoot,
        matrixEnvironment,
      );
      expect(goVersion.stdout).toContain(`go version go${floorGoVersion} `);

      const vitestPackage = createRequire(import.meta.url).resolve('vitest/package.json');
      const { stdout, stderr } = await execFileText(
        process.execPath,
        [
          join(dirname(vitestPackage), 'vitest.mjs'),
          'run',
          '--project',
          'e2e',
          conformanceSpecPath,
        ],
        {
          cwd: repositoryRoot,
          env: new EnvService().resolveChildEnvironment({
            FORCE_COLOR: '0',
            STAINLEX_MATRIX_GO: floorGoVersion,
          }),
          maxBuffer: 64 * 1024 * 1024,
          timeout: matrixTimeoutMs,
        },
      );

      expect(stripVTControlCharacters(`${stdout}${stderr}`)).toMatch(/Tests\s+4 passed \(4\)/u);
    },
    matrixTimeoutMs,
  );
});
