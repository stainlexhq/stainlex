import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { diagnosticCatalogue, DiagnosticCollector } from '@stainlex/diagnostics';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type ICheckWorkspace,
  type ITargetCheckCommand,
  type ITargetWriter,
  TargetCheckStep,
  TargetReleaseState,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { CheckCommandUnavailableException } from '../exceptions/check-command-unavailable.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckCommandRequest } from '../interfaces/i-check-command-request.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckWorkspaceService } from './check-workspace.service.js';

const model = await buildAcmeSdkModel();
const root = mkdtempSync(join(tmpdir(), 'stainlex-check-workspace-'));

/** One command the fake runner was given, with what the workspace held at that moment. */
interface IStartedCommand {
  /** The command. */
  command: string;
  /** Its request. */
  request: ICheckCommandRequest;
  /** The names in its working directory. */
  files: readonly string[];
}

describe('CheckWorkspaceService (F31, M9 task 765)', () => {
  let collector: DiagnosticCollector;
  let cacheDirectory: string;
  let sdkPath: string;
  let installs: IChildProcessRequest[];
  let started: IStartedCommand[];
  let installExitCode: number;
  let failingCommand: string | null;
  let missingCommand: string | null;
  let hasNpm: boolean;

  beforeEach(() => {
    const directory = mkdtempSync(join(root, 'case-'));
    cacheDirectory = join(directory, 'cache');
    sdkPath = join(directory, 'sdk');
    mkdirSync(join(sdkPath, 'packages/server'), { recursive: true });
    writeFileSync(join(sdkPath, 'packages/server/package.json'), '{}');
    collector = new DiagnosticCollector(diagnosticCatalogue);
    installs = [];
    started = [];
    installExitCode = 0;
    failingCommand = null;
    missingCommand = null;
    hasNpm = true;
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const workspace: ICheckWorkspace = {
    subject: 'MCP server',
    packages: { zod: '3.25.76', '@acme/tool': '^1.2.0' },
    copies: [{ from: 'packages/server', to: 'server' }],
    files: [{ path: 'start.cjs', content: '' }],
  };
  const toCommand = (step: TargetCheckStep, command: string): ITargetCheckCommand => ({
    step,
    command,
    toolchain: ToolchainKind.nodePackage,
    args: [],
  });
  const sdkCommand = toCommand(TargetCheckStep.lint, 'sdk-lint');
  const workspaceCommands = [
    { ...toCommand(TargetCheckStep.lint, 'compile'), workspace },
    { ...toCommand(TargetCheckStep.test, 'start.cjs'), workspace },
  ];

  /** Runs the check of a stub target with the given commands. */
  function check(
    options: Partial<ITargetCheckRequest> = {},
    commands: readonly ITargetCheckCommand[] = [sdkCommand, ...workspaceCommands],
  ): Promise<string | null> {
    const writer: ITargetWriter = {
      target: 'typescript',
      releaseState: TargetReleaseState.shipped,
      resolveCheckCommands: () => commands,
      ownedPaths: null,
      isSdkJsonNeeded: () => false,
      inspect: () => ({ shapes: [], warnings: [] }),
      write: () => Promise.resolve([]),
    };
    const service = new CheckWorkspaceService({
      checkCommandRunnerService: {
        runStepCommand: (request, { command }): Promise<boolean> => {
          started.push({ command, request, files: readdirSync(request.workingDirectory).sort() });
          return command === missingCommand
            ? Promise.reject(new CheckCommandUnavailableException('typescript', 'no such file'))
            : Promise.resolve(command !== failingCommand);
        },
      },
      processRunner: {
        run: (request): Promise<IChildProcessOutcome> => {
          installs.push(request);
          if (installExitCode === 0) {
            for (const name of ['zod', '@acme/tool']) {
              mkdirSync(join(request.cwd, 'node_modules', name), { recursive: true });
              writeFileSync(join(request.cwd, 'node_modules', name, 'package.json'), '{}');
            }
          }
          return Promise.resolve({
            exitCode: installExitCode,
            signal: null,
            timedOut: false,
            spawnError: null,
            output: 'npm error',
            outputHead: 'npm error',
            stdout: '',
            stderr: '',
            outputChars: 9,
            isOutputCut: false,
          });
        },
      },
      toolchainService: {
        resolve: (kind): string => {
          if (kind === ToolchainKind.npm && !hasNpm) {
            throw new ToolchainNotFoundException(externalToolchains.npm);
          }
          return kind;
        },
      },
      cacheDirectory,
      timeoutMs: 1_000,
    });
    return service.check(
      {
        selectedTarget: {
          writer,
          outputPath: sdkPath,
          artefactsModule: null,
          registryPublishers: [],
        },
        model,
        sdkPath,
        mockSpecPath: null,
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
        resolveDependencyOutputPath: () => '',
        ...options,
      },
      collector,
    );
  }

  const listStarted = (): readonly string[] => started.map(({ command }) => command);
  const listFindings = (): ReadonlyArray<readonly string[]> =>
    collector.list().map(({ code, severity }) => [code, severity]);

  it('installs the packages once, and runs the commands beside a copy of the package', async () => {
    await check();
    await check({ isOffline: true });

    expect(installs).toHaveLength(1);
    expect(installs[0]?.args.slice(-2)).toEqual(['@acme/tool@^1.2.0', 'zod@3.25.76']);
    expect(listStarted()).toEqual(['compile', 'start.cjs', 'compile', 'start.cjs']);
    expect(started[0]?.files).toEqual(['server', 'start.cjs']);
    expect(collector.list()).toEqual([]);
  });

  it('works outside the SDK, and deletes what it made', async () => {
    await check();

    const directory = started[0]?.request.workingDirectory ?? '';
    expect(directory.startsWith(cacheDirectory)).toBe(true);
    expect(existsSync(directory)).toBe(false);
    expect(readdirSync(sdkPath)).toEqual(['packages']);
  });

  it('leaves the test step out with --skip-tests', async () => {
    await check({ isTestStepSkipped: true });

    expect(listStarted()).toEqual(['compile']);
  });

  it('stops at the first command that fails', async () => {
    failingCommand = 'compile';
    await check();

    expect(listStarted()).toEqual(['compile']);
  });

  it('warns with --offline and a cold cache, and installs nothing', async () => {
    await check({ isOffline: true });

    expect(installs).toEqual([]);
    expect(started).toEqual([]);
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);
    expect(collector.list()[0]?.message).toMatch(
      /^The MCP server of the typescript SDK was written but not checked: .*--offline/u,
    );
  });

  it('warns when npm fails, and leaves no half install for the next build', async () => {
    installExitCode = 1;
    await check();
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);

    installExitCode = 0;
    await check();
    expect(installs).toHaveLength(2);
    expect(listStarted()).toEqual(['compile', 'start.cjs']);
  });

  it('warns when npm is not found', async () => {
    hasNpm = false;
    await check();

    expect(listFindings()).toEqual([['Toolchain/NotFound', 'warning']]);
  });

  it('warns when the cache folder cannot be created, and names it (R93)', async () => {
    writeFileSync(cacheDirectory, 'a file, not a folder');
    await check();

    expect(started).toEqual([]);
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);
    expect(collector.list()[0]?.message).toContain('was written but not checked');
    expect(collector.list()[0]?.message).toContain(cacheDirectory);
  });

  it('warns when the package cannot be copied into the run folder (R93)', async () => {
    rmSync(join(sdkPath, 'packages/server'), { recursive: true });
    await check();

    expect(started).toEqual([]);
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);
  });

  /** Finds the one folder the packages were installed into. */
  function findInstalledFolder(): string {
    const [key = ''] = readdirSync(join(cacheDirectory, 'check-packages'));
    return join(cacheDirectory, 'check-packages', key);
  }

  it('installs again, once, when a file of the packages is gone (R93)', async () => {
    await check();
    rmSync(join(findInstalledFolder(), 'node_modules/zod'), { recursive: true });
    await check();
    await check();

    expect(installs).toHaveLength(2);
    expect(existsSync(join(findInstalledFolder(), 'node_modules/zod/package.json'))).toBe(true);
    expect(readdirSync(join(cacheDirectory, 'check-packages'))).toHaveLength(1);
    expect(collector.list()).toEqual([]);
  });

  it('warns with --offline and a damaged cache, and runs nothing (R93)', async () => {
    await check();
    started = [];
    rmSync(join(findInstalledFolder(), 'node_modules/zod'), { recursive: true });
    await check({ isOffline: true });

    expect(installs).toHaveLength(1);
    expect(started).toEqual([]);
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);
  });

  it('warns when a command is still missing after the install, and names the folder to delete (R93)', async () => {
    missingCommand = 'compile';
    await check();

    expect(listStarted()).toEqual(['compile']);
    expect(listFindings()).toEqual([['Toolchain/EnvironmentUnavailable', 'warning']]);
    expect(collector.list()[0]?.message).toContain(`delete ${findInstalledFolder()}`);
  });

  it('says what the summary adds: nothing when it passed, else that it failed or was not checked', async () => {
    expect(await check()).toBeNull();
    failingCommand = 'compile';
    expect(await check()).toBe('the MCP server failed its check');
    hasNpm = false;
    rmSync(cacheDirectory, { recursive: true });
    expect(await check()).toBe('the MCP server was not checked');
  });

  it('does nothing for a target without a workspace, or when the check is skipped', async () => {
    await check({}, [sdkCommand]);
    await check({ isWorkspaceCheckSkipped: true });

    expect(installs).toEqual([]);
    expect(started).toEqual([]);
  });
});
