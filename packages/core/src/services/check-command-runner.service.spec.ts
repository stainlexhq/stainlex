import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
  DomainException,
} from '@stainlex/diagnostics';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type IChildProcessOutcome,
  type ITargetWriter,
  TargetCheckStep,
  TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { CheckCommandUnavailableException } from '../exceptions/check-command-unavailable.exception.js';
import { MissingTargetWriterException } from '../exceptions/missing-target-writer.exception.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { ToolchainService } from './toolchain.service.js';

/** tsc and Jest each start a toolchain, which takes a few seconds on a cold machine. */
const toolchainTimeoutMs = 60_000;

/** The runners' own command limit: far above a passing command, well below the spec's timeout. */
const commandTimeoutMs = 45_000;

const childProcessService = new ChildProcessService(new EnvService(), 1_000);
const toolchainService = new ToolchainService(new EnvService());

const model = await buildAcmeSdkModel();

/** What most runs here have in common: the TypeScript target, with no variables of its own. */
const typescriptRun = { target: 'typescript', model, environment: {} };

describe('CheckCommandRunnerService', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService([typeScriptWriter]),
    childProcessService,
    toolchainService,
    commandTimeoutMs,
  );
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-check-runner-'));
  let outputPath: string;
  let collector: DiagnosticCollector;
  let counter = 0;

  beforeEach(() => {
    counter += 1;
    // The name has spaces, to prove no shell word-splitting is involved.
    outputPath = join(temporaryRoot, `sdk output ${counter}`);
    mkdirSync(outputPath);
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Writes a minimal TypeScript project, one source file, for the lint step to check.
   */
  function writeTypeScriptProject(source: string): void {
    writeFileSync(
      join(outputPath, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, types: [] },
        include: ['*.ts'],
      }),
    );
    writeFileSync(join(outputPath, 'sample.ts'), source);
  }

  /**
   * Writes a minimal Jest project with one plain JavaScript test, so the failure is the test's own
   * and not a missing preset.
   */
  function writeJestProject(testBody: string): void {
    writeFileSync(
      join(outputPath, 'jest.config.js'),
      "module.exports = { testEnvironment: 'node' };\n",
    );
    writeFileSync(
      join(outputPath, 'sample.test.js'),
      `test('the account balance adds up', () => {\n${testBody}\n});\n`,
    );
  }

  it(
    'returns true and adds nothing when the lint step passes',
    { timeout: toolchainTimeoutMs },
    async () => {
      writeTypeScriptProject('export const total: number = 1;\n');

      const passed = await runner.run(
        {
          ...typescriptRun,
          step: TargetCheckStep.lint,
          workingDirectory: outputPath,
        },
        collector,
      );

      expect(passed).toBe(true);
      expect(collector.list()).toEqual([]);
    },
  );

  it(
    'a failing lint step adds LinterCommandError naming typescript and the compiler output',
    { timeout: toolchainTimeoutMs },
    async () => {
      writeTypeScriptProject("export const total: number = 'text';\n");

      const passed = await runner.run(
        {
          ...typescriptRun,
          step: TargetCheckStep.lint,
          workingDirectory: outputPath,
        },
        collector,
      );

      expect(passed).toBe(false);
      expect(collector.list()).toEqual([
        expect.objectContaining({
          code: 'LinterCommandError',
          severity: DiagnosticSeverity.error,
          target: 'typescript',
          message: expect.stringMatching(/typescript.*lint[\s\S]*TS2322/) as string,
        }),
      ]);
    },
  );

  it(
    'returns true and adds nothing when the test step passes',
    { timeout: toolchainTimeoutMs },
    async () => {
      writeJestProject('expect(1 + 1).toBe(2);');

      const passed = await runner.run(
        {
          ...typescriptRun,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
        },
        collector,
      );

      expect(passed).toBe(true);
      expect(collector.list()).toEqual([]);
    },
  );

  it(
    'a failing test step adds TestCommandError naming typescript',
    { timeout: toolchainTimeoutMs },
    async () => {
      writeJestProject('expect(1 + 1).toBe(3);');

      const passed = await runner.run(
        {
          ...typescriptRun,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
        },
        collector,
      );

      expect(passed).toBe(false);
      expect(collector.list()).toEqual([
        expect.objectContaining({
          code: 'TestCommandError',
          severity: DiagnosticSeverity.error,
          target: 'typescript',
          message: expect.stringContaining('the account balance adds up') as string,
        }),
      ]);
      expect(collector.list()[0]?.message).toContain('typescript');
    },
  );

  it(
    "passes the request's environment variables to the command",
    { timeout: toolchainTimeoutMs },
    async () => {
      writeJestProject("expect(process.env['TEST_API_BASE_URL']).toBe('http://127.0.0.1:4999');");

      const passed = await runner.run(
        {
          target: 'typescript',
          model,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
          environment: { TEST_API_BASE_URL: 'http://127.0.0.1:4999' },
        },
        collector,
      );

      expect(collector.list()).toEqual([]);
      expect(passed).toBe(true);
    },
  );

  it('reports an output directory that does not exist as a failed step', async () => {
    const passed = await runner.run(
      {
        target: 'typescript',
        model,
        step: TargetCheckStep.lint,
        workingDirectory: join(outputPath, 'missing'),
        environment: {},
      },
      collector,
    );

    expect(passed).toBe(false);
    expect(collector.list().map((diagnostic) => diagnostic.code)).toEqual(['LinterCommandError']);
  });

  it(
    'keeps only the tail of very long output in the message',
    { timeout: toolchainTimeoutMs },
    async () => {
      const noisyWriter: ITargetWriter = {
        ...typeScriptWriter,
        target: 'noisy',
        resolveCheckCommands: () => [
          {
            step: TargetCheckStep.test,
            command: 'typescript/bin/tsc',
            toolchain: ToolchainKind.nodePackage,
            args: ['--noEmit', '-p', 'tsconfig.json'],
          },
        ],
        write: typeScriptWriter.write.bind(typeScriptWriter),
        inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
        isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
      };
      const noisyRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([noisyWriter]),
        childProcessService,
        toolchainService,
        commandTimeoutMs,
      );
      const lines = Array.from(
        { length: 3000 },
        (_, index) => `export const value${index}: number = 'text';`,
      );
      writeTypeScriptProject(`${lines.join('\n')}\n`);

      await noisyRunner.run(
        {
          target: 'noisy',
          model,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
          environment: {},
        },
        collector,
      );

      const [diagnostic] = collector.list();
      expect(diagnostic?.message.length).toBeLessThan(5000);
      expect(diagnostic?.message).toContain('sample.ts(3000,');
      // The first errors are kept too, not only the last ones, and what was left out is counted.
      expect(diagnostic?.message).toContain('sample.ts(1,14): error TS2322');
      expect(diagnostic?.message).toMatch(/\[\.\.\. \d+ characters of output left out \.\.\.\]/);
      // LF only, and the cut tail starts at a whole line, not mid-word.
      expect(diagnostic?.message).not.toContain('\r');
      expect(diagnostic?.message.split('\n')[1]).toMatch(/^sample\.ts\(\d+,\d+\): error TS2322/);
    },
  );

  it.each([
    ['keeps the first line of output that was not cut', false, 'line 1\nline 2\n'],
    [
      'keeps the head, a marker and the whole lines of output that was cut',
      true,
      'head 1\nhead 2\n[... 6000 characters of output left out ...]\nline 2\n',
    ],
  ])('%s, even at the 2000-character limit', async (_label, isOutputCut, expected) => {
    // Exactly 2000 characters, the runner's limit: only the child's own flag says whether it lost
    // anything.
    const output = `line 1\r\nline 2\r\n${'x'.repeat(2000 - 16)}`;
    const outputHead = isOutputCut ? 'head 1\r\nhead 2\r\nhead 3 part' : '';
    const failedOutcome: IChildProcessOutcome = {
      exitCode: 1,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: output,
      stderr: '',
      output,
      outputHead,
      outputChars: isOutputCut ? outputHead.length + 6000 + output.length : output.length,
      isOutputCut,
    };
    /** Answers every run with the same failed outcome, so the boundary is exact. */
    class FixedOutcomeChildProcessService extends ChildProcessService {
      override run(): Promise<IChildProcessOutcome> {
        return Promise.resolve(failedOutcome);
      }
    }
    const fixedRunner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([typeScriptWriter]),
      new FixedOutcomeChildProcessService(new EnvService(), 1_000),
      toolchainService,
      commandTimeoutMs,
    );

    await fixedRunner.run(
      {
        ...typescriptRun,
        step: TargetCheckStep.lint,
        workingDirectory: outputPath,
      },
      collector,
    );

    const [, excerpt = ''] = (collector.list()[0]?.message ?? '').split('typescript/bin/tsc\n');
    expect(excerpt.startsWith(expected)).toBe(true);
    expect(excerpt).not.toContain('\r');
  });

  it(
    'kills a command that runs past the time limit and reports it as the step failing',
    { timeout: toolchainTimeoutMs },
    async () => {
      const watchingWriter: ITargetWriter = {
        ...typeScriptWriter,
        target: 'watching',
        // `tsc --watch` never exits on its own: the stand-in for a hung test runner.
        resolveCheckCommands: () => [
          {
            step: TargetCheckStep.test,
            command: 'typescript/bin/tsc',
            toolchain: ToolchainKind.nodePackage,
            args: ['--watch', '-p', 'tsconfig.json'],
          },
        ],
        write: typeScriptWriter.write.bind(typeScriptWriter),
        inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
        isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
      };
      const impatientRunner = new CheckCommandRunnerService(
        new TargetWriterRegistryService([watchingWriter]),
        childProcessService,
        toolchainService,
        3_000,
      );
      writeTypeScriptProject('export const total: number = 1;\n');

      const passed = await impatientRunner.run(
        {
          target: 'watching',
          model,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
          environment: {},
        },
        collector,
      );

      expect(passed).toBe(false);
      expect(collector.list()).toEqual([
        expect.objectContaining({
          code: 'TestCommandError',
          target: 'watching',
          message: expect.stringContaining('timed out after 3000 ms') as string,
        }),
      ]);
    },
  );

  it(
    'runs commands with colour turned off, so messages carry no escape codes',
    { timeout: toolchainTimeoutMs },
    async () => {
      writeJestProject(
        "expect([process.env['NO_COLOR'], process.env['FORCE_COLOR']]).toEqual(['1', '0']);",
      );

      const passed = await runner.run(
        {
          ...typescriptRun,
          step: TargetCheckStep.test,
          workingDirectory: outputPath,
        },
        collector,
      );

      expect(collector.list()).toEqual([]);
      expect(passed).toBe(true);
    },
  );

  it('is an internal fault, not a DomainException, when no writer is registered for the target', async () => {
    const outcome = runner.run(
      {
        target: 'python',
        model,
        step: TargetCheckStep.lint,
        workingDirectory: outputPath,
        environment: {},
      },
      collector,
    );

    await expect(outcome).rejects.toBeInstanceOf(MissingTargetWriterException);
    await expect(outcome).rejects.not.toBeInstanceOf(DomainException);
    await expect(outcome).rejects.toThrow(/python target: no target writer is registered/);
  });

  it('returns true when the target declares no command for the step', async () => {
    const lintOnlyWriter: ITargetWriter = {
      ...typeScriptWriter,
      target: 'lint-only',
      resolveCheckCommands: () =>
        typeScriptWriter
          .resolveCheckCommands(model)
          .filter((command) => command.step === TargetCheckStep.lint),
      write: typeScriptWriter.write.bind(typeScriptWriter),
      inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
      isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
    };
    const lintOnlyRunner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([lintOnlyWriter]),
      childProcessService,
      toolchainService,
      commandTimeoutMs,
    );

    const passed = await lintOnlyRunner.run(
      {
        target: 'lint-only',
        model,
        step: TargetCheckStep.test,
        workingDirectory: outputPath,
        environment: {},
      },
      collector,
    );

    expect(passed).toBe(true);
    expect(collector.list()).toEqual([]);
  });

  it('a missing tsc is CheckCommandUnavailable with exit code 1', async () => {
    const missingTscWriter: ITargetWriter = {
      ...typeScriptWriter,
      target: 'missing-tsc',
      resolveCheckCommands: () => [
        {
          step: TargetCheckStep.lint,
          command: 'no-such-typescript/bin/tsc',
          toolchain: ToolchainKind.nodePackage,
          args: [],
        },
      ],
      write: typeScriptWriter.write.bind(typeScriptWriter),
      inspect: typeScriptWriter.inspect.bind(typeScriptWriter),
      isSdkJsonNeeded: typeScriptWriter.isSdkJsonNeeded.bind(typeScriptWriter),
    };
    const missingTscRunner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([missingTscWriter]),
      childProcessService,
      toolchainService,
      commandTimeoutMs,
    );

    const outcome = missingTscRunner.run(
      {
        target: 'missing-tsc',
        model,
        step: TargetCheckStep.lint,
        workingDirectory: outputPath,
        environment: {},
      },
      collector,
    );

    await expect(outcome).rejects.toBeInstanceOf(CheckCommandUnavailableException);
    await expect(outcome).rejects.toBeInstanceOf(DomainException);
    await expect(outcome).rejects.toMatchObject({ code: 'checkCommandUnavailable', exitCode: 1 });
    await expect(outcome).rejects.toThrow(/no-such-typescript\/bin\/tsc is not installed/);
  });
});
