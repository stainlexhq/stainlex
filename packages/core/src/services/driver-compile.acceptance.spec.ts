import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { ContractRow, type ILoadedScenario, ScenarioOutcomeKind } from '@stainlex/conformance';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { createTypescriptModule } from '@stainlex/target-typescript';
import { createWriterKitModule } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkCommandTimeoutMs } from '../constants/check-command-timeout.constant.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { ConformanceRunnerService } from './conformance-runner.service.js';
import { writeFixtureSources } from './conformance-runner.spec-support.js';
import { EnvService } from './env.service.js';
import { ToolchainService } from './toolchain.service.js';

/**
 * The smallest SDK the driver compiles beside: a tsconfig that, like the generated one, sets no
 * `types`, and a client class.
 */
const minimalSdkFiles = [
  {
    path: 'sdk/tsconfig.json',
    content: JSON.stringify({
      compilerOptions: {
        target: 'es2020',
        lib: ['es2020'],
        module: 'commonjs',
        moduleResolution: 'node',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      },
    }),
  },
  { path: 'sdk/src/index.ts', content: 'export default class Client {}\n' },
];

/**
 * The TypeScript driver compiled from a fixture root under the operating system's temp directory,
 * which has no `node_modules` above it: `@types/node` must still resolve, from stainlex's own
 * installation (Task 16 review, Important 1).
 */
describe('the TypeScript conformance driver compile', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-driver-compile-'));
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('compiles from a fixture root under os.tmpdir(), where no node_modules holds @types/node', async () => {
    const { yamlSourceService } = createSourcePositionsModule();
    const configModule = createConfigModule(yamlSourceService);
    const openapiModule = createOpenapiModule(
      yamlSourceService,
      new NodeRemoteDocumentFetcher(null),
    );
    const { modelNamingService } = createSdkModelModule(openapiModule, configModule);
    const { typeScriptConformanceDriver } = createTypescriptModule(modelNamingService);
    const childProcessService = new ChildProcessService(new EnvService(), 1_000);
    const toolchainService = new ToolchainService(new EnvService());
    const checkCommandRunnerService = new CheckCommandRunnerService(
      createWriterKitModule([], { nextFloat: () => 0.5 }).targetWriterRegistryService,
      childProcessService,
      toolchainService,
      checkCommandTimeoutMs,
    );
    const builtFixturesDirectory = join(temporaryRoot, '.fixtures');
    const fixtureRoot = join(builtFixturesDirectory, 'typescript-default', 'basic');
    const scenario: ILoadedScenario = {
      row: ContractRow.harness,
      id: 'smoke',
      path: 'packages/conformance/scenarios/harness/smoke.yml',
      scenario: {
        fixture: 'basic',
        description: 'smoke',
        client: {},
        routes: [],
        calls: [],
        expect: { requests: [], outcomes: [] },
        divergences: [],
        targetExceptions: [],
      },
      fixtureEditions: [],
    };
    const parts: IConformanceRunnerParts = {
      buildWithModel: () => {
        for (const file of minimalSdkFiles) {
          mkdirSync(join(fixtureRoot, file.path, '..'), { recursive: true });
          writeFileSync(join(fixtureRoot, file.path), file.content);
        }
        return Promise.resolve({
          outcome: {
            diagnostics: [],
            isFailing: false,
            writtenTargets: [],
            failedTargets: [],
            error: null,
          },
          model,
        });
      },
      loadScenarios: () => Promise.resolve([scenario]),
      runScenario: (loaded) =>
        Promise.resolve({
          id: loaded.id,
          fixture: loaded.scenario.fixture,
          row: loaded.row,
          outcome: existsSync(join(fixtureRoot, 'build', 'conformance', 'src', 'driver.js'))
            ? ScenarioOutcomeKind.pass
            : ScenarioOutcomeKind.fail,
          failures: [],
        }),
      runChildProcess: (request) => childProcessService.run(request),
      resolveInstalledPath: (target, specifier) =>
        checkCommandRunnerService.resolveInstalledPath(target, specifier),
      toolchain: toolchainService,
      drivers: [typeScriptConformanceDriver],
      fixturesDirectory: join(temporaryRoot, 'fixtures'),
      builtFixturesDirectory,
      cpuCount: 1,
      compileTimeoutMs: checkCommandTimeoutMs,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    writeFixtureSources(parts.fixturesDirectory, [scenario]);
    const runner = new ConformanceRunnerService(parts);

    const report = await runner.run({
      target: 'typescript',
      scenarioPatterns: [scenario.id],
      runtime: null,
      isIsolated: false,
      buildVariant: null,
    });

    expect(report.isFailing).toBe(false);
    expect(report.results.map((result) => result.outcome)).toEqual([ScenarioOutcomeKind.pass]);
  });
});
