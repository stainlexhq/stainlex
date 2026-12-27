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
  type IToolEnvironmentVariable,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../../targets/go/test/fixture-model.js';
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

/**
 * The Petstore operations left out of the staged config, each for a reason in the spec itself:
 * `inventory` answers a map, which the Go writer does not write yet (task 1332 adds it); the others
 * declare only error responses (400, 404), so Prism answers every call to them with the 400 and the
 * generated test, which expects success, fails.
 */
const petstoreExcludedMethods: readonly RegExp[] = [
  /^ {6}inventory:.*\n/mu,
  /^ {6}delete: delete \/pet\/\{petId\}\n/mu,
  /^ {6}delete_order: .*\n/mu,
  /^ {6}update: put \/user\/\{username\}\n/mu,
  /^ {6}delete: delete \/user\/\{username\}\n/mu,
];

/**
 * The Petstore config's OAuth2 scheme (`petstore_auth`), which most of its operations require and
 * which Prism enforces: bound as a client option, so the generated tests send a dummy token.
 */
const petstoreOAuthOption =
  '    petstore_auth: { type: string, read_env: PETSTORE_AUTH_TOKEN, auth: { security_scheme: petstore_auth } }\n';

/**
 * Stages the Petstore config: the OAuth2 client option, without the excluded methods, with the Go target.
 *
 * @param config - the fixture's `stainless.yml`.
 * @returns the staged config.
 */
function stagePetstoreConfig(config: string): string {
  const withAuth = config.replace(/^(\s{4}api_key:.*\n)/mu, `$1${petstoreOAuthOption}`);
  return `${petstoreExcludedMethods.reduce((text, method) => text.replace(method, ''), withAuth)}${petstoreGoTarget}`;
}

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
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { goWriter } = createGoModule(
    createSdkModelModule(openapiModule, createConfigModule(yamlSourceService)).modelNamingService,
  );
  // The runner starts `go` with its command's variables over stainlex's own environment, so the
  // seeded offline cache reaches it through the commands of this spec's own writer, which keep their
  // own GOFLAGS last.
  const offlineEnv = Object.entries(planGoSeed(repositoryRoot).offlineEnv).map(
    ([name, value]): IToolEnvironmentVariable => ({ name, value }),
  );
  const offlineCommands = goWriter.resolveCheckCommands().map((command): ITargetCheckCommand => ({
    ...command,
    env: [...offlineEnv, ...(command.env ?? [])],
  }));
  const offlineWriter = Object.assign(goWriter, {
    resolveCheckCommands: (): readonly ITargetCheckCommand[] => offlineCommands,
  });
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
   * @returns the checks' outcome and the diagnostics they raised.
   */
  async function checkFixture(
    fixtureDirectory: string,
    specFile: string,
    name: string,
    isTestStepSkipped: boolean,
  ): Promise<IFixtureCheck> {
    const staged = join(scratchRoot, `${name}-source`);
    cpSync(fixtureDirectory, staged, { recursive: true });
    cpSync(join(fixtureDirectory, specFile), join(staged, 'openapi.yml'));
    const configPath = resolveFixtureConfigPath(staged);
    const config = readFileSync(configPath, 'utf8');
    if (!config.includes('  go:')) {
      writeFileSync(configPath, stagePetstoreConfig(config));
    }
    const model = await buildFixtureModel(staged, ['go']);
    const artefactsModule = createArtefactsModule(
      goWriter.languageProfile,
      new SpecPointerService(),
    );
    const specCollector = new DiagnosticCollector(diagnosticCatalogue);
    const spec = await openapiModule.specLoaderService.load(
      {
        specPaths: [join(staged, 'openapi.yml')],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: [],
        configPositions: null,
      },
      specCollector,
    );
    if (spec === null) {
      throw new Error(`the ${name} spec did not load`);
    }
    const mockSpecFile = artefactsModule.mockSpecFileService.build(spec);
    const sdkPath = join(scratchRoot, `${name}-sdk`);
    for (const file of await goWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    })) {
      mkdirSync(dirname(join(sdkPath, file.path)), { recursive: true });
      writeFileSync(join(sdkPath, file.path), file.content);
    }
    writeFileSync(join(sdkPath, mockSpecFile.path), mockSpecFile.content);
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
        cacheDirectory: scratchRoot,
        timeoutMs: checkTimeoutMs,
        listener: silentCheckEnvironmentListener,
      }),
    });
    const { outcome } = await check.check(
      {
        selectedTarget: {
          writer: goWriter,
          artefactsModule,
          registryPublishers: [],
          outputPath: sdkPath,
        },
        model,
        sdkPath,
        mockSpecPath: join(sdkPath, mockSpecFile.path),
        readmeContent: null,
        isTestStepSkipped,
        isOffline: false,
        resolveDependencyOutputPath: refuseDependencyOutputPath,
      },
      collector,
    );
    return { outcome, collector };
  }

  it(
    'passes go build, go vet and go test against Prism for the Petstore SDK',
    async () => {
      const { outcome, collector } = await checkFixture(
        petstoreDirectory,
        'openapi3.yaml',
        'petstore',
        false,
      );

      expect(
        collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );

  it(
    'passes go build, go vet and go test against Prism for the client-core SDK',
    async () => {
      const { outcome, collector } = await checkFixture(
        clientCoreDirectory,
        'openapi.yml',
        'client-core',
        false,
      );

      expect(
        collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );
});
