import { createHash } from 'node:crypto';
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
import { CheckCommandUnavailableException } from '../exceptions/check-command-unavailable.exception.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import type { ICheckWorkspaceParts } from '../interfaces/i-check-workspace-parts.js';
import type { ICheckWorkspaceRun } from '../interfaces/i-check-workspace-run.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { installNpmPackages } from './install-npm-packages.function.js';
import { isInstallComplete } from './npm-install-state.function.js';
import { toUncheckedCause } from './unchecked-cause.function.js';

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
 * - A check that cannot run is a Warning, and the package is written unchecked: no npm, a failed install, a cold cache
 *   under `--offline`, or a cache folder that cannot be written (R93). A cache that has lost files is filled again. A cold cache is no Error here, unlike Python's, because the SDK itself was checked.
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
   * @returns what the build's summary says of the package: `null` when it passed or the target has none.
   */
  async check(
    request: ITargetCheckRequest,
    collector: DiagnosticCollector,
  ): Promise<string | null> {
    const commands = request.selectedTarget.writer
      .resolveCheckCommands(request.model)
      .filter(({ workspace }) => workspace !== undefined);
    const workspace = commands[0]?.workspace;
    if (workspace === undefined || request.isWorkspaceCheckSkipped === true) {
      return null;
    }
    try {
      const isPassed = await this.runInWorkspace(request, workspace, commands, collector);
      return isPassed ? null : `the ${workspace.subject} failed its check`;
    } catch (error) {
      const { target } = request.selectedTarget.writer;
      const { code, reason } = toUncheckedCause(error);
      collector.add({
        code,
        severity: DiagnosticSeverity.warning,
        message: `The ${workspace.subject} of the ${target} SDK was written but not checked: ${reason}`,
        location: { spec: null, config: null, surface: null },
        target,
        fix: null,
      });
      return `the ${workspace.subject} was not checked`;
    }
  }

  /**
   * Finds or installs the packages, fills a new folder below them and runs the commands there.
   *
   * @returns whether every command passed.
   * @throws ToolchainNotFoundException when npm is not found.
   * @throws CheckEnvironmentUnavailableException when the packages could not be had.
   * @throws the file system's error when a folder or a copy could not be written.
   */
  private async runInWorkspace(
    request: ITargetCheckRequest,
    workspace: ICheckWorkspace,
    commands: readonly ITargetCheckCommand[],
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const packagesDirectory = await this.ensurePackages(workspace.packages, request.isOffline);
    const directory = await mkdtemp(join(packagesDirectory, 'run-'));
    try {
      await this.fillWorkspace(directory, request.sdkPath, workspace);
      return await this.runCommands(request, { directory, packagesDirectory }, commands, collector);
    } catch (error) {
      if (!(error instanceof CheckCommandUnavailableException)) {
        throw error;
      }
      throw new CheckEnvironmentUnavailableException(
        `the packages in the cache lack a program it needs; delete ${packagesDirectory} and build again`,
        false,
      );
    } finally {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Installs the packages unless they are all in the cache: a folder that has lost some is filled again.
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
    if (await isInstallComplete(directory)) {
      return directory;
    }
    if (isOffline) {
      throw new CheckEnvironmentUnavailableException(
        `the packages it needs are not all in ${directory}, ${checkEnvironmentOfflineHint}`,
        true,
      );
    }
    await installNpmPackages(this.parts, { directory, packages: specifiers });
    if (!(await isInstallComplete(directory))) {
      throw new CheckEnvironmentUnavailableException(
        `${checkEnvironmentInstallFailedReason}: delete ${directory} and build again`,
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
  ): Promise<boolean> {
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
        return false;
      }
    }
    return true;
  }
}
