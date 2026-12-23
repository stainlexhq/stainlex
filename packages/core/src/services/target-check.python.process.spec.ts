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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { planPyrightSeed } from '../../../../tools/seed-pyright.mjs';
import {
  planPythonSeed,
  requirePythonWheelhouse,
  resolvePythonEnvironment,
} from '../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IFixtureCheck } from '../interfaces/i-fixture-check.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';

/** The repository root, where the seeded wheelhouse, interpreters and pyright live. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The reduced client-core fixture the conformance run builds. */
const clientCoreDirectory = join(
  repositoryRoot,
  'packages/conformance/fixtures/client-core-static',
);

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
 * - The wheelhouse pins mypy 1.17.1 where the SDK lists `mypy==1.17`, so uv is given an override for
 *   that one pin; nothing else differs from what a user's first online build installs.
 * - Petstore, Spotify and Honcho are M18's acceptance specs (design 3 §14): the Python writer still
 *   refuses shapes in each until the shape lanes land, so they are not written here yet.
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
    const overrides = join(scratchRoot, 'overrides.txt');
    writeFileSync(overrides, 'mypy==1.17.1\n');
    const seededPython = resolvePythonEnvironment(repositoryRoot);
    for (const [name, value] of Object.entries(seededPython)) {
      vi.stubEnv(name, value);
    }
    vi.stubEnv('UV_OFFLINE', '1');
    vi.stubEnv('UV_NO_INDEX', '1');
    vi.stubEnv('UV_PYTHON_DOWNLOADS', 'never');
    vi.stubEnv('UV_FIND_LINKS', planPythonSeed(repositoryRoot, scratchRoot).wheelhouseDirectory);
    vi.stubEnv('UV_OVERRIDE', overrides);
    vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', planPyrightSeed(repositoryRoot).entryPath);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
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
  ): Promise<IFixtureCheck> {
    const staged = join(scratchRoot, `${name}-source`);
    cpSync(fixtureDirectory, staged, { recursive: true });
    cpSync(join(fixtureDirectory, specFile), join(staged, 'openapi.yml'));
    const configPath = join(staged, 'stainless.yml');
    writeFileSync(configPath, `${readFileSync(configPath, 'utf8')}${pythonTarget}`);
    const model = await buildFixtureModel(staged, ['python']);
    expect(pythonWriter.inspect(model).shapes).toEqual([]);
    const sdkPath = join(scratchRoot, `${name}-sdk`);
    for (const file of await pythonWriter.write(model, { generatorVersion: '0.0.0-test' })) {
      mkdirSync(dirname(join(sdkPath, file.path)), { recursive: true });
      writeFileSync(join(sdkPath, file.path), file.content);
    }
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const check = new TargetCheckService({
      checkCommandRunnerService: runner,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        runner,
        checkTimeoutMs,
      ),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService: new ToolchainService(new EnvService()),
        cacheDirectory: join(scratchRoot, 'cache'),
        timeoutMs: checkTimeoutMs,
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
      );

      expect(
        collector.list().filter(({ severity }) => severity !== DiagnosticSeverity.note),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );
});
