import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type ISdkTargetWriter,
  type IToolchain,
  TargetCheckStep,
  TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckStepRequest } from '../interfaces/i-check-step-request.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';

const commandTimeoutMs = 45_000;

const childProcessService = new ChildProcessService(new EnvService(), 1_000);

const model = await buildAcmeSdkModel();

describe('CheckCommandRunnerService toolchains', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-check-toolchain-'));
  let outputPath: string;
  let collector: DiagnosticCollector;
  let counter = 0;

  beforeEach(() => {
    counter += 1;
    outputPath = join(temporaryRoot, `sdk output ${counter}`);
    mkdirSync(outputPath);
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  describe('toolchains other than nodePackage', () => {
    /** A python check command, declared by a stub writer. */
    const pythonWriter: ISdkTargetWriter = {
      ...typeScriptWriter,
      target: 'python-stub',
      resolveCheckCommands: () => [
        {
          step: TargetCheckStep.lint,
          command: 'ruff',
          toolchain: ToolchainKind.python,
          args: ['-e', 'process.exit(0)'],
        },
      ],
      write: typeScriptWriter.write.bind(typeScriptWriter),
      inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
      isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
      buildCheckConfigFiles: typeScriptWriter.buildCheckConfigFiles.bind(typeScriptWriter),
      snippetCheckCommand: null,
      buildSnippetCheckFiles: () => [],
    };
    const pythonRequest = (): ICheckStepRequest => ({
      target: 'python-stub',
      model,
      step: TargetCheckStep.lint,
      workingDirectory: outputPath,
      environment: {},
    });

    it('runs the executable the toolchain resolves, with the command arguments as they are', async () => {
      // Node stands in for Python: `-e` evaluates its argument as a script.
      const stubToolchain: IToolchain = { resolve: () => process.execPath };
      const pythonRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([pythonWriter]),
        childProcessService,
        stubToolchain,
        commandTimeoutMs,
      );

      await expect(pythonRunner.run(pythonRequest(), collector)).resolves.toBe(true);
      expect(collector.list()).toEqual([]);
    });

    it('finds a Node package in the toolchain modules directory before its own installation (M6 task 596)', () => {
      const modulesDirectory = join(temporaryRoot, 'toolchain', 'node_modules');
      mkdirSync(join(modulesDirectory, 'typescript', 'bin'), { recursive: true });
      writeFileSync(join(modulesDirectory, 'typescript', 'bin', 'tsc'), '');
      const toolchain: IToolchain = {
        resolve: () => process.execPath,
        resolveModulesDirectory: () => modulesDirectory,
      };
      const runner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([pythonWriter]),
        childProcessService,
        toolchain,
        commandTimeoutMs,
      );

      expect(runner.resolveInstalledPath('typescript', 'typescript/bin/tsc')).toBe(
        join(modulesDirectory, 'typescript', 'bin', 'tsc'),
      );
      expect(() => runner.resolveInstalledPath('typescript', 'no-such-package/bin/x')).toThrow(
        `no-such-package/bin/x is not installed with stainlex nor in ${modulesDirectory}`,
      );
    });

    it('reports a missing toolchain as Toolchain/NotFound, never a raw ENOENT', async () => {
      const missingToolchain: IToolchain = {
        resolve: () => {
          throw new ToolchainNotFoundException(externalToolchains.python);
        },
      };
      const pythonRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([pythonWriter]),
        childProcessService,
        missingToolchain,
        commandTimeoutMs,
      );

      await expect(pythonRunner.run(pythonRequest(), collector)).resolves.toBe(false);
      expect(collector.list()).toHaveLength(1);
      expect(collector.list()[0]).toMatchObject({
        code: 'Toolchain/NotFound',
        severity: DiagnosticSeverity.error,
        target: 'python-stub',
      });
      expect(collector.list()[0]?.message).not.toMatch(/ENOENT/);
    });

    it('writes the SDK and warns when go is not found', () => {
      const goWriter: ISdkTargetWriter = {
        ...pythonWriter,
        target: 'go-stub',
        resolveCheckCommands: () => [
          {
            step: TargetCheckStep.lint,
            command: 'go',
            toolchain: ToolchainKind.go,
            args: ['build'],
          },
          { step: TargetCheckStep.lint, command: 'go', toolchain: ToolchainKind.go, args: ['vet'] },
          {
            step: TargetCheckStep.test,
            command: 'go',
            toolchain: ToolchainKind.go,
            args: ['test'],
          },
        ],
      };
      const goRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([goWriter]),
        childProcessService,
        {
          resolve: (): string => {
            throw new ToolchainNotFoundException(externalToolchains.go);
          },
        },
        commandTimeoutMs,
      );

      expect(goRunner.reportMissingToolchain('go-stub', model, collector, [])).toBe(
        'Go was not found',
      );
      expect(collector.list()).toHaveLength(1);
      expect(collector.list()[0]).toMatchObject({
        code: 'Toolchain/NotFound',
        severity: DiagnosticSeverity.warning,
        target: 'go-stub',
      });
    });

    it('raises nothing and runs the checks when the toolchain is found', () => {
      const foundRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([pythonWriter]),
        childProcessService,
        { resolve: (): string => process.execPath },
        commandTimeoutMs,
      );

      expect(foundRunner.reportMissingToolchain('python-stub', model, collector, [])).toBeNull();
      expect(collector.list()).toEqual([]);
    });

    it('runs every command of a step in order and stops at the first failure', async () => {
      const failingWriter: ISdkTargetWriter = {
        ...pythonWriter,
        resolveCheckCommands: () => [
          {
            step: TargetCheckStep.lint,
            command: 'first',
            toolchain: ToolchainKind.python,
            args: ['-e', 'process.exit(1)'],
          },
          {
            step: TargetCheckStep.lint,
            command: 'second',
            toolchain: ToolchainKind.python,
            args: ['-e', 'process.exit(0)'],
          },
        ],
      };
      const runner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([failingWriter]),
        childProcessService,
        { resolve: (): string => process.execPath },
        commandTimeoutMs,
      );

      await expect(runner.run(pythonRequest(), collector)).resolves.toBe(false);
      expect(collector.list()).toHaveLength(1);
      expect(collector.list()[0]?.message).toContain('first');
    });
  });
  describe('a check environment (M18 task 1350)', () => {
    const environmentWriter: ISdkTargetWriter = {
      ...typeScriptWriter,
      write: typeScriptWriter.write.bind(typeScriptWriter),
      inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
      isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
      buildCheckConfigFiles: typeScriptWriter.buildCheckConfigFiles.bind(typeScriptWriter),
      snippetCheckCommand: null,
      buildSnippetCheckFiles: () => [],
      target: 'python-env-stub',
      resolveCheckCommands: () => [
        {
          step: TargetCheckStep.lint,
          command: 'pyright',
          toolchain: ToolchainKind.pyright,
          args: [],
        },
        {
          step: TargetCheckStep.lint,
          command: 'mypy',
          toolchain: ToolchainKind.python,
          args: ['-m', 'mypy', '.'],
        },
      ],
    };
    const environmentRunner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([environmentWriter]),
      childProcessService,
      {
        resolve: (kind): string => {
          if (kind === ToolchainKind.nodePackage) {
            return 'node';
          }
          throw new ToolchainNotFoundException(externalToolchains.python);
        },
      },
      commandTimeoutMs,
    );

    it('runs python on the environment and pyright with --pythonpath, never a PATH toolchain', async () => {
      const run = vi.spyOn(childProcessService, 'run').mockResolvedValue({
        exitCode: 0,
        signal: null,
        timedOut: false,
        spawnError: null,
        stdout: '',
        stderr: '',
        output: '',
        outputHead: '',
        outputChars: 0,
        isOutputCut: false,
      });

      const passed = await environmentRunner.run(
        {
          target: 'python-env-stub',
          model,
          step: TargetCheckStep.lint,
          workingDirectory: outputPath,
          environment: {},
          checkEnvironment: {
            pythonInterpreter: '/venv/python',
            pyright: '/cache/pyright/index.js',
          },
        },
        collector,
      );
      const invocations = run.mock.calls.map(([request]) => [request.command, ...request.args]);
      run.mockRestore();

      expect(passed).toBe(true);
      expect(invocations).toEqual([
        ['node', '/cache/pyright/index.js', '--pythonpath', '/venv/python'],
        ['/venv/python', '-m', 'mypy', '.'],
      ]);
    });

    it('does not look for the toolchains the environment provides', () => {
      expect(
        environmentRunner.reportMissingToolchain('python-env-stub', model, collector, [
          ToolchainKind.python,
          ToolchainKind.pyright,
        ]),
      ).toBeNull();
      expect(collector.list()).toEqual([]);
    });
  });
});
