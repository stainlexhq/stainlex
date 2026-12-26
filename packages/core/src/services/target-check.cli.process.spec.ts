import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { createConfigModule } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { createCliModule } from '@stainlex/target-cli';
import { createGoModule } from '@stainlex/target-go';
import {
  goTarget,
  type IOutputFile,
  type ISdkTargetWriter,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../../targets/go/test/fixture-model.js';
import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** A spec of a few operations, each of which Prism answers with success. */
const specYaml = `openapi: 3.0.3
info: { title: Orders API, version: 1.0.0 }
security: [{ BearerAuth: [] }]
paths:
  /orders:
    post:
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name, address]
              properties:
                name: { type: string }
                address: { type: object, required: [city], properties: { city: { type: string } } }
                tags: { type: array, items: { type: string } }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Order' } } } }
  /orders/{order_id}:
    get:
      parameters:
        - { name: order_id, in: path, required: true, schema: { type: string } }
        - { name: expand, in: query, required: true, schema: { type: string } }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Order' } } } }
components:
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
  schemas:
    Order: { type: object, required: [id], properties: { id: { type: string } } }
`;

const configYaml = `organization: { name: acme }
environments: { production: https://api.acme.example }
client_settings:
  opts:
    api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  orders:
    models: { order: Order }
    methods:
      create: post /orders
      retrieve: get /orders/{order_id}
targets:
  go: { package_name: acme, production_repo: acme/acme-go, options: { enable_v2: true } }
  cli: { binary_name: acme, production_repo: acme/acme-cli }
`;

/** `go build`, `go vet` and `go test` of a CLI, from a cold build cache. */
const checkTimeoutMs = 900_000;

/** The checks `build` runs on a written CLI (F30, M10 task 815; design §4.4). */
describe('TargetCheckService on a written CLI', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-checks-'));
  const sdkPath = join(root, 'acme-go');
  const cliPath = join(root, 'acme-cli');
  const { yamlSourceService } = createSourcePositionsModule();
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { modelNamingService } = createSdkModelModule(
    openapiModule,
    createConfigModule(yamlSourceService),
  );
  const { cliWriter } = createCliModule(modelNamingService);
  const { goWriter } = createGoModule(modelNamingService);
  const artefactsModule = createArtefactsModule(
    cliWriter.languageProfile,
    new SpecPointerService(),
  );
  const processes = new ChildProcessService(new EnvService(), checkTimeoutMs);
  const toolchainService = new ToolchainService(new EnvService());
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService([cliWriter]),
    processes,
    {
      resolve: (kind): string => toolchainService.resolve(kind),
      resolveModulesDirectory: (): null => null,
    },
    checkTimeoutMs,
  );
  let model: ISdkModel;

  /** Writes files under a folder. */
  function writeTree(directory: string, files: readonly IOutputFile[]): void {
    for (const { content, path } of files) {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), content);
    }
  }

  /** Writes a target's output. */
  const writeTarget = async (writer: ISdkTargetWriter, directory: string): Promise<void> => {
    writeTree(
      directory,
      await writer.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
  };

  /** Checks the written CLI, and returns the outcome with the Errors raised. */
  async function check(): Promise<{ outcome: TargetCheckOutcome; errors: string[] }> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const service = new TargetCheckService({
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
        toolchainService,
        cacheDirectory: root,
        timeoutMs: checkTimeoutMs,
        listener: silentCheckEnvironmentListener,
      }),
    });
    const { outcome } = await service.check(
      {
        selectedTarget: {
          writer: cliWriter,
          artefactsModule,
          registryPublishers: [],
          outputPath: cliPath,
        },
        model,
        sdkPath: cliPath,
        mockSpecPath: join(cliPath, 'scripts/mock-spec.json'),
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
        resolveDependencyOutputPath: (target) => (target === goTarget ? sdkPath : ''),
      },
      collector,
    );
    const errors = collector
      .list()
      .filter(({ severity }) => severity === DiagnosticSeverity.error)
      .map(({ detail, message }) => `${message}\n${detail ?? ''}`);
    return { outcome, errors };
  }

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    // Go reads its modules from the seeded cache alone: `GOPROXY` names no server.
    for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
      vi.stubEnv(name, value);
    }
    const source = join(root, 'source');
    writeTree(source, [
      { path: 'openapi.yml', content: specYaml },
      { path: 'stainless.yml', content: configYaml },
    ]);
    model = await buildFixtureModel(source, ['go', 'cli']);
    await writeTarget(goWriter, sdkPath);
    await writeTarget(cliWriter, cliPath);
    const spec = await openapiModule.specLoaderService.load(
      {
        specPaths: [join(source, 'openapi.yml')],
        allowRemoteRefs: false,
        readPaths: [],
        transforms: [],
        configPositions: null,
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );
    if (spec === null) {
      throw new Error('the spec did not load');
    }
    writeTree(cliPath, [artefactsModule.mockSpecFileService.build(spec)]);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'checks the cli against the sibling go sdk without editing go.mod, offline',
    async () => {
      const before = join(root, 'before');
      cpSync(cliPath, before, { recursive: true });

      expect(await check()).toEqual({ outcome: TargetCheckOutcome.passed, errors: [] });
      for (const path of ['go.mod', 'go.sum']) {
        expect(readFileSync(join(cliPath, path), 'utf8')).toBe(
          readFileSync(join(before, path), 'utf8'),
        );
      }
    },
    checkTimeoutMs,
  );

  it(
    'fails when the CLI does not compile against that SDK',
    async () => {
      writeFileSync(join(cliPath, 'pkg/cmd/broken.go'), 'package cmd\n\nvar broken int = "text"\n');

      const { errors, outcome } = await check();
      expect(outcome).toBe(TargetCheckOutcome.failed);
      expect(errors.join('\n')).toContain('broken.go');
    },
    checkTimeoutMs,
  );
});
