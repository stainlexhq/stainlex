import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createPythonModule } from '@stainlex/target-python';
import { TargetWriterRegistryService } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { requirePythonWheelhouse } from '../../../../tools/seed-python-wheelhouse.mjs';
import { useSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { buildFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IFixtureCheck } from '../interfaces/i-fixture-check.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';
import { refuseDependencyOutputPath } from './refuse-dependency-output-path.function.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';
import { resolveFixtureConfigPath } from '../../../../test/support/fixture-config-path.mjs';

/** The repository root, where the seeded wheelhouse, interpreters and pyright live. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The reduced client-core fixture the conformance run builds. */
const clientCoreDirectory = join(
  repositoryRoot,
  'packages/conformance/fixtures/client-core-static',
);

/** The vendored Spotify Web API fixture (sonallux, MIT; its NOTICE). */
const spotifyDirectory = join(repositoryRoot, 'test/fixtures/openapi/spotify');

/**
 * The subresources whose one method pages with Spotify's `offset_page` scheme. The Python writer writes that scheme
 * now (`python-spotify.spec.ts`, task 1326), but this check has not run the pages through pyright, mypy and pytest
 * (it needs the seeded wheelhouse, which CI has), so they stay out of it until it does.
 */
const offsetPagedSubresources: ReadonlyArray<readonly string[]> = [
  ['resources', 'albums', 'subresources'],
  ['resources', 'artists', 'subresources'],
  ['resources', 'me', 'subresources'],
];

/**
 * Stages Spotify's config without what the Python writer refuses: the `offset_page` scheme and the three methods
 * that page with it (`albums.tracks.list`, `artists.albums.list`, `me.top_artists.list`), each its subresource's only
 * method. Every other method is built.
 *
 * @param config - the vendored `stainless.yml`.
 * @returns the edited config.
 */
function withoutOffsetPages(config: string): string {
  const document = parseDocument(config);
  document.delete('pagination');
  for (const path of offsetPagedSubresources) {
    document.deleteIn(path);
  }
  return document.toString();
}

/** The Python target a fixture's config lacks, appended to its `targets`, which is its last key. */
const pythonTarget = '  python: { package_name: acme }\n';

/** Installing the environment from the wheelhouse, then pyright, mypy and pytest: within ten minutes. */
const checkTimeoutMs = 600_000;

const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-python-build-checks-'));
const processes = new ChildProcessService(new EnvService(), checkTimeoutMs);

/**
 * Runs the checks of the Python writer as `build` does (M18 task 1350): its environment prepared by
 * `PythonCheckEnvironmentService` with uv, here pointed at the seeded wheelhouse and interpreters
 * through uv's own variables (no network, P8), the seeded pyright, then pyright, mypy and pytest
 * against the shipped Prism on the spec.
 *
 * @remarks
 * - The environment is the one every spec that drives `build` sets (`useSeededCheckEnvironment`):
 *   uv offline on the seeded wheelhouse and interpreters, and the seeded pyright.
 * - Spotify is built without the `offset_page` scheme and its three methods (`withoutOffsetPages`). Petstore and Honcho are left to M18's acceptance specs (design 3 §14).
 */
describe('TargetCheckService on a written Python SDK (M18 task 1350)', () => {
  const { pythonWriter } = createPythonModule(new ModelNamingService());
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService([pythonWriter]),
    processes,
    new ToolchainService(new EnvService()),
    checkTimeoutMs,
  );

  beforeAll(() => {
    requirePythonWheelhouse(repositoryRoot);
  });
  useSeededCheckEnvironment();

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  /**
   * Stages a fixture with the Python target, writes its SDK and checks it.
   *
   * @returns the outcome and the diagnostics the check raised.
   */
  async function checkFixture(
    fixtureDirectory: string,
    specFile: string,
    name: string,
    editConfig: (config: string) => string,
  ): Promise<IFixtureCheck> {
    const staged = join(scratchRoot, `${name}-source`);
    cpSync(fixtureDirectory, staged, { recursive: true });
    cpSync(join(fixtureDirectory, specFile), join(staged, 'openapi.yml'));
    const configPath = resolveFixtureConfigPath(staged);
    writeFileSync(configPath, editConfig(readFileSync(configPath, 'utf8')));
    const model = await buildFixtureModel(staged, ['python']);
    expect(pythonWriter.inspect(model).shapes).toEqual([]);
    const sdkPath = join(scratchRoot, `${name}-sdk`);
    for (const file of await pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    })) {
      mkdirSync(dirname(join(sdkPath, file.path)), { recursive: true });
      writeFileSync(join(sdkPath, file.path), file.content);
    }
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const check = new TargetCheckService({
      checkWorkspaceService: createUnusedCheckWorkspaceService(),
      projectCheckService: createUnusedProjectCheckService(),
      checkCommandRunnerService: runner,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        runner,
        checkTimeoutMs,
      ),
      snippetCheckService: new SnippetCheckService(runner),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService: new ToolchainService(new EnvService()),
        cacheDirectory: join(scratchRoot, 'cache'),
        timeoutMs: checkTimeoutMs,
        listener: silentCheckEnvironmentListener,
      }),
    });
    const { outcome } = await check.check(
      {
        selectedTarget: {
          writer: pythonWriter,
          artefactsModule: createArtefactsModule(
            pythonWriter.languageProfile,
            new SpecPointerService(),
          ),
          registryPublishers: [],
          outputPath: sdkPath,
        },
        model,
        sdkPath,
        mockSpecPath: join(staged, 'openapi.yml'),
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
        resolveDependencyOutputPath: refuseDependencyOutputPath,
      },
      collector,
    );
    return { outcome, collector };
  }

  it(
    'passes pyright, mypy and pytest against Prism for the client-core SDK',
    async () => {
      const { outcome, collector } = await checkFixture(
        clientCoreDirectory,
        'openapi.yml',
        'client-core',
        (config) => `${config}${pythonTarget}`,
      );

      expect(
        collector.list().filter(({ severity }) => severity !== DiagnosticSeverity.note),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );

  it(
    // M18 task 1353: mypy, and pyright and pytest, are clean under the written requirements-dev.lock.
    'passes pyright, mypy and pytest against Prism for the Spotify SDK installed from its lock',
    async () => {
      const { outcome, collector } = await checkFixture(
        spotifyDirectory,
        'openapi.yml',
        'spotify',
        withoutOffsetPages,
      );

      expect(
        collector.list().filter(({ severity }) => severity !== DiagnosticSeverity.note),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );
});
