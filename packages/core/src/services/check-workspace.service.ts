import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type ICheckWorkspace,
  type ITargetCheckCommand,
  TargetCheckStep,
} from '@stainlex/writer-kit';

import {
  checkEnvironmentInstallFailedReason,
  checkEnvironmentKeyLength,
  checkEnvironmentOfflineHint,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckWorkspaceParts } from '../interfaces/i-check-workspace-parts.js';
import type { ICheckWorkspaceRun } from '../interfaces/i-check-workspace-run.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { installNpmPackages } from './install-npm-packages.function.js';

/** The folder, under the stainlex cache directory, with one install for each set of packages. */
const workspacePackagesFolder = 'check-packages';

/**
 * Checks the package a target writes beside its SDK, such as the TypeScript SDK's MCP server (F31, M9 task 765), with
 * the target's commands that name a workspace (`ITargetCheckCommand.workspace`).
 *
 * @remarks
 * - The packages the commands need are installed once, online, into the user cache, in a folder named by the set of
 *   packages: one install serves every SDK. A run works in a new folder inside it, so Node and tsc find the packages in
 *   the `node_modules` above, and nothing is written into the SDK.
 * - **A finding never holds the SDK back.** A command that fails is an Error, so the build exits `1`, and the SDK is
 *   written, as for a README block: it passed its own checks, and until 0.4 a config with `mcp_server` had its SDK
 *   written (R92).
 * - Packages that cannot be had (no npm, a failed install, or a cold cache under `--offline`) are a Warning, and the
 *   package is written unchecked. A cold cache is no Error here, unlike Python's, because the SDK itself was checked.
 */
export class CheckWorkspaceService {
  /**
   * @param parts - the command runner, npm's process runner, the toolchain, the cache directory and the time limit.
   */
  constructor(private readonly parts: ICheckWorkspaceParts) {}

  /**
   * Runs the commands of the target's workspace, up to the first that fails.
   *
   * @param request - the target, its SDK model, the prepared SDK and the run's options: `--skip-tests` leaves out the
   *   test step's commands, and `--offline` installs nothing.
   * @param collector - receives a failed command's Error, or the Warning of a package that was not checked.
   */
  async check(request: ITargetCheckRequest, collector: DiagnosticCollector): Promise<void> {
    const commands = request.selectedTarget.writer
      .resolveCheckCommands(request.model)
      .filter(({ workspace }) => workspace !== undefined);
    const workspace = commands[0]?.workspace;
    if (workspace === undefined || request.isWorkspaceCheckSkipped === true) {
      return;
    }
    const packagesDirectory = await this.preparePackages(request, workspace, collector);
    if (packagesDirectory === null) {
      return;
    }
    const directory = await mkdtemp(join(packagesDirectory, 'run-'));
    try {
      await this.fillWorkspace(directory, request.sdkPath, workspace);
      await this.runCommands(request, { directory, packagesDirectory }, commands, collector);
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Finds the workspace's packages in the cache, installing them online when they are not there.
   *
   * @returns the folder that holds their `node_modules`, or `null` when they could not be had, which is reported.
   */
  private async preparePackages(
    { selectedTarget, isOffline }: ITargetCheckRequest,
    { subject, packages }: ICheckWorkspace,
    collector: DiagnosticCollector,
  ): Promise<string | null> {
    try {
      return await this.ensurePackages(packages, isOffline);
    } catch (error) {
      if (
        !(error instanceof CheckEnvironmentUnavailableException) &&
        !(error instanceof ToolchainNotFoundException)
      ) {
        throw error;
      }
      const { target } = selectedTarget.writer;
      collector.add({
        code: error.diagnosticCode,
        severity: DiagnosticSeverity.warning,
        message: `The ${subject} of the ${target} SDK was written but not checked: ${error.message}`,
        location: { spec: null, config: null, surface: null },
        target,
        fix: null,
      });
      return null;
    }
  }

  /**
   * Installs the packages unless they are in the cache.
   *
   * @returns the folder that holds their `node_modules`.
   * @throws ToolchainNotFoundException when npm is not found.
   * @throws CheckEnvironmentUnavailableException when they are not in the cache and `isOffline` is on, or npm fails.
   */
  private async ensurePackages(
    packages: ICheckWorkspace['packages'],
    isOffline: boolean,
  ): Promise<string> {
    const specifiers = Object.entries(packages)
      .map(([name, range]) => `${name}@${range}`)
      .sort();
    const key = createHash('sha256').update(specifiers.join('\n')).digest('hex');
    const directory = join(
      this.parts.cacheDirectory,
      workspacePackagesFolder,
      key.slice(0, checkEnvironmentKeyLength),
    );
    if (existsSync(directory)) {
      return directory;
    }
    if (isOffline) {
      throw new CheckEnvironmentUnavailableException(
        `the packages it needs are not in the cache, ${checkEnvironmentOfflineHint}`,
        true,
      );
    }
    await installNpmPackages(this.parts, { directory, packages: specifiers });
    if (!existsSync(directory)) {
      throw new CheckEnvironmentUnavailableException(
        `${checkEnvironmentInstallFailedReason}: ${directory} could not be written`,
        false,
      );
    }
    return directory;
  }

  /** Puts the SDK's files and the check's own into the run's folder. */
  private async fillWorkspace(
    directory: string,
    sdkPath: string,
    { copies, files }: ICheckWorkspace,
  ): Promise<void> {
    for (const { from, to } of copies) {
      await cp(join(sdkPath, from), join(directory, to), { recursive: true });
    }
    for (const { path, content } of files) {
      await writeFile(join(directory, path), content, 'utf8');
    }
  }

  /** Runs the commands in order, up to the first that fails, whose Error the runner adds. */
  private async runCommands(
    { selectedTarget, sdkPath, isTestStepSkipped }: ITargetCheckRequest,
    { directory, packagesDirectory }: ICheckWorkspaceRun,
    commands: readonly ITargetCheckCommand[],
    collector: DiagnosticCollector,
  ): Promise<void> {
    const wantedCommands = commands.filter(
      ({ step }) => !isTestStepSkipped || step !== TargetCheckStep.test,
    );
    for (const command of wantedCommands) {
      const isPassed = await this.parts.checkCommandRunnerService.runStepCommand(
        {
          target: selectedTarget.writer.target,
          step: command.step,
          workingDirectory: directory,
          environment: {},
          checkPaths: { sdkPath, configDirectory: directory },
          commandDirectories: [directory, join(packagesDirectory, 'node_modules')],
        },
        command,
        collector,
      );
      if (!isPassed) {
        return;
      }
    }
  }
}
