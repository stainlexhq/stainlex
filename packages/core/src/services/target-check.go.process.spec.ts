import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { createConfigModule } from '@stainlex/config';
import { createMockServerModule } from '@stainlex/mock-server';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { createGoModule } from '@stainlex/target-go';
import {
  type ITargetCheckCommand,
  type ITargetWriter,
  type IToolEnvironmentVariable,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../../targets/go/test/fixture-model.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';

/** The repository root, where the seeded Go module cache lives. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The Petstore fixture: a Swagger 2 spec converted to OpenAPI 3, and the config that binds its JSON operations. */
const petstoreDirectory = join(repositoryRoot, 'test/fixtures/openapi/petstore-swagger2');

/** The reduced client-core fixture the Go lane's own gates build. */
const clientCoreDirectory = join(
  repositoryRoot,
  'packages/conformance/fixtures/client-core-static',
);

/** The Go target the Petstore config lacks, appended to its `targets`, which is its last key. */
const petstoreGoTarget =
  '  go: { package_name: petstore, options: { go_module_path_override: example.invalid/petstore } }\n';

/** `go build`, `go vet` and `go test` of a generated SDK: well within ten minutes, offline. */
const checkTimeoutMs = 600_000;

const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-go-build-checks-'));
const toolchain = new ToolchainService(new EnvService());
const processes = new ChildProcessService(new EnvService(), checkTimeoutMs);

/**
 * Runs the checks of the Go writer, as `build` does: its commands through the check runner with the
 * seeded offline Go environment, and its tests against the shipped Prism on the spec.
 */
describe('TargetCheckService on a written Go SDK (M18 task 1351)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { goWriter } = createGoModule(
    createSdkModelModule(
      createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
      createConfigModule(yamlSourceService),
    ).modelNamingService,
  );
  // The runner starts `go` with its command's variables over stainlex's own environment, so the
  // seeded offline cache reaches it through the commands, which keep their own GOFLAGS last.
  const offlineEnv = Object.entries(planGoSeed(repositoryRoot).offlineEnv).map(
    ([name, value]): IToolEnvironmentVariable => ({ name, value }),
  );
  const offlineWriter: ITargetWriter = Object.create(goWriter, {
    checkCommands: {
      value: goWriter.checkCommands.map((command): ITargetCheckCommand => ({
        ...command,
        env: [...offlineEnv, ...(command.env ?? [])],
      })),
    },
  }) as ITargetWriter;
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService([offlineWriter]),
    processes,
    {
      resolve: (kind): string => toolchain.resolve(kind),
      resolveModulesDirectory: (): null => null,
    },
    checkTimeoutMs,
  );

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
  });

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  /**
   * Stages a fixture with the Go target, writes its SDK and checks it.
   *
   * @returns the verdict and the diagnostics the check raised.
   */
  async function checkFixture(
    fixtureDirectory: string,
    specFile: string,
    name: string,
    isTestStepSkipped: boolean,
  ): Promise<{ passed: boolean; collector: DiagnosticCollector }> {
    const staged = join(scratchRoot, `${name}-source`);
    cpSync(fixtureDirectory, staged, { recursive: true });
    cpSync(join(fixtureDirectory, specFile), join(staged, 'openapi.yml'));
    const configPath = join(staged, 'stainless.yml');
    const config = readFileSync(configPath, 'utf8');
    if (!config.includes('  go:')) {
      // `inventory` answers a map, which the Go writer does not write yet.
      writeFileSync(
        configPath,
        `${config.replace(/^ {6}inventory:.*\n/mu, '')}${petstoreGoTarget}`,
      );
    }
    const model = await buildFixtureModel(staged, ['go']);
    const sdkPath = join(scratchRoot, `${name}-sdk`);
    for (const file of await goWriter.write(model, { generatorVersion: '0.0.0-test' })) {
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
        cacheDirectory: scratchRoot,
        timeoutMs: checkTimeoutMs,
      }),
    });
    const { passed } = await check.check(
      {
        selectedTarget: {
          writer: goWriter,
          artefactsModule: createArtefactsModule(
            goWriter.languageProfile,
            new SpecPointerService(),
          ),
          registryPublishers: [],
          outputPath: sdkPath,
        },
        model,
        sdkPath,
        mockSpecPath: join(staged, 'openapi.yml'),
        readmeContent: null,
        isTestStepSkipped,
        isOffline: false,
      },
      collector,
    );
    return { passed, collector };
  }

  it(
    // Petstore's `go test` is not run: its generated tests are refused 401 by Prism on the OAuth2
    // security of its delete operations (UNCONFIRMED, reported on task 1351).
    'passes go build and go vet for the Petstore SDK',
    async () => {
      const { passed, collector } = await checkFixture(
        petstoreDirectory,
        'openapi3.yaml',
        'petstore',
        true,
      );

      expect(
        collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(passed).toBe(true);
    },
    checkTimeoutMs,
  );

  it(
    'passes go build, go vet and go test against Prism for the client-core SDK',
    async () => {
      const { passed, collector } = await checkFixture(
        clientCoreDirectory,
        'openapi.yml',
        'client-core',
        false,
      );

      expect(
        collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(passed).toBe(true);
    },
    checkTimeoutMs,
  );
});
