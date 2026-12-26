import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { diagnosticCatalogue, DiagnosticCollector } from '@stainlex/diagnostics';
import { ReadmeBlockUnitService } from '@stainlex/artefacts';
import { createMockServerModule } from '@stainlex/mock-server';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type IChildProcessOutcome,
  type IOutputFile,
  type ITargetCheckCommand,
  TargetCheckStep,
  TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { CheckWorkspaceService } from './check-workspace.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';

const root = mkdtempSync(join(tmpdir(), 'stainlex-check-workspace-process-'));
const commandTimeoutMs = 60_000;
const compilerPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A package whose one source has a type error, and the command that compiles it, as the MCP server's is. */
const brokenFiles: Readonly<Record<string, string>> = {
  'tsconfig.json': JSON.stringify({
    compilerOptions: { strict: true, outDir: 'dist', types: [] },
    include: ['index.ts'],
  }),
  'index.ts': 'export const total: number = "one";\n',
};
const compile: ITargetCheckCommand = {
  step: TargetCheckStep.lint,
  command: 'typescript/bin/tsc',
  toolchain: ToolchainKind.nodePackage,
  args: ['-p', 'server/tsconfig.json'],
  workspace: {
    subject: 'MCP server',
    packages: { typescript: '5.8.3' },
    copies: [{ from: 'packages/server', to: 'server' }],
    files: [],
  },
};

/** The SDK's own checks pass, and tsc runs for real on a server that does not compile (M9 task 765). */
describe('a package beside the SDK that does not compile', () => {
  it('raises LinterCommandError, and the SDK is written', async () => {
    const processes = new ChildProcessService(new EnvService(), 1_000);
    const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
    const writer = Object.assign(typeScriptWriter, {
      resolveCheckCommands: (): readonly ITargetCheckCommand[] => [compile],
      buildCheckConfigFiles: (): readonly IOutputFile[] => [],
      readmeCheckCommand: null,
      snippetCheckCommand: null,
    });
    const toolchainService = new ToolchainService(new EnvService());
    const runner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([writer]),
      processes,
      toolchainService,
      commandTimeoutMs,
    );
    const sdkPath = join(root, 'sdk');
    mkdirSync(join(sdkPath, 'packages/server'), { recursive: true });
    for (const [name, content] of Object.entries(brokenFiles)) {
      writeFileSync(join(sdkPath, 'packages/server', name), content);
    }
    const service = new TargetCheckService({
      checkWorkspaceService: new CheckWorkspaceService({
        checkCommandRunnerService: runner,
        // npm's place is taken by a copy of the compiler of this checkout.
        processRunner: {
          run: (request): Promise<IChildProcessOutcome> => {
            const bin = join(request.cwd, 'node_modules/typescript/bin');
            mkdirSync(bin, { recursive: true });
            writeFileSync(join(bin, 'tsc'), `require(${JSON.stringify(compilerPath)});\n`);
            return processes.run({ ...request, args: ['-e', ''] });
          },
        },
        toolchainService,
        cacheDirectory: join(root, 'cache'),
        timeoutMs: commandTimeoutMs,
      }),
      projectCheckService: createUnusedProjectCheckService(),
      checkCommandRunnerService: runner,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        runner,
        commandTimeoutMs,
      ),
      snippetCheckService: new SnippetCheckService(runner),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService,
        cacheDirectory: 'unused',
        timeoutMs: commandTimeoutMs,
        listener: silentCheckEnvironmentListener,
      }),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const result = await service.check(
      {
        selectedTarget: {
          writer,
          artefactsModule: null,
          registryPublishers: [],
          outputPath: 'out',
        },
        model: await buildAcmeSdkModel(),
        sdkPath,
        mockSpecPath: null,
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
        resolveDependencyOutputPath: () => '',
      },
      collector,
    );

    expect(result).toEqual({
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
      packageCheckNote: 'the MCP server failed its check',
    });
    expect(collector.list()).toMatchObject([{ code: 'LinterCommandError', severity: 'error' }]);
    expect(collector.list()[0]?.message).toMatch(
      /^The typescript MCP server lint step failed[^]*TS2322/u,
    );
    expect(existsSync(join(sdkPath, 'packages/server/dist'))).toBe(false);
  });
});
