import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import { pythonCheckUnneededPackages } from '@stainlex/target-python';
import {
  type IChildProcessOutcome,
  pyrightGoldenToolchainVersion,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  checkedSdkLinkName,
  checkEnvironmentExtra,
  checkRequirementsFileName,
  devLockFileName,
  checkEnvironmentKeyFiles,
  checkEnvironmentKeyLength,
  checkEnvironmentMarkerName,
  checkEnvironmentOutputLimitChars,
  checkEnvironmentRecipe,
  checkEnvironmentToolchains,
  checkVenvFolder,
  checkVenvPythonPath,
  pyrightPackageName,
  pythonCheckCacheFolder,
  pythonVersionFileName,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckEnvironmentLease } from '../interfaces/i-check-environment-lease.js';
import type { ICheckEnvironmentRequest } from '../interfaces/i-check-environment-request.js';
import type { IPythonCheckEnvironmentParts } from '../interfaces/i-python-check-environment-parts.js';
import { warnTargetNotChecked } from './check-environment-warning.function.js';
import { acquireCheckEnvironmentLock } from './check-environment-lock.function.js';

/** What `offline` adds to a cold-cache reason. */
const offlineHint = 'and --offline installs nothing; build once without --offline to install it';

/** The reason the build summary gives for a check environment that could not be installed. */
const installFailedReason = 'its check environment could not be installed';

/** A `requirements-dev.lock` pin line: a normalised name, then `==`. */
const lockPinPattern = /^[a-z0-9][a-z0-9.-]*==/u;

/** Asks the venv's Python where its packages go, so the SDK's link is written there. */
const purelibQuery = 'import sysconfig; print(sysconfig.get_path("purelib"))';

/**
 * Prepares the environment a Python SDK's checks run in (F22, F35; M18 task 1350, H-18 (a), design 3
 * §9.2): a uv venv holding the SDK's dependencies with its `aiohttp` extra and the check requirements,
 * cached in the user cache directory by the hash of the SDK's `pyproject.toml` and lock, plus the
 * pinned pyright.
 *
 * @remarks
 * - Only a writer with a command on a toolchain the environment provides (`python`, `pyright`) gets
 *   one; every other target is `notNeeded`.
 * - uv comes from `STAINLEX_TOOLCHAIN_UV` or `PATH`. Without it, or without npm when pyright must be
 *   installed, one `Toolchain/NotFound` Warning is raised and the SDK is written unchecked (H-17 (a)).
 * - pyright is `STAINLEX_TOOLCHAIN_PYRIGHT`, else `pyright@1.1.399` installed with stainlex's npm into
 *   `<cache>/pyright/1.1.399`, never a pyright on `PATH` (ruling Q1). The install goes to a fresh
 *   sibling directory renamed into place, so a failed or racing install never leaves a half one.
 * - A cold environment is installed online once: `uv venv --clear` on the SDK's Python minor, then
 *   `uv pip install` of the SDK's `requirements-dev.lock` (less `pythonCheckUnneededPackages`, task 1353) with
 *   `-r pyproject.toml --extra aiohttp`, then the marker. The
 *   SDK itself is not installed: each build links its `src` into the venv with one `.pth` file, as
 *   hatchling's editable install does, under the environment's lock, which its checks hold until
 *   `release` (ruling Q4).
 * - Under `--offline` nothing is installed: a cold environment or pyright is an Error
 *   `Toolchain/EnvironmentUnavailable` and the target is not written. Any other failure is that code as
 *   a Warning, and the SDK is written unchecked (ruling Q5).
 * - Install commands run with stainlex's own environment, so uv's own variables (an index, a mirror,
 *   `UV_OFFLINE`) reach them.
 */
export class PythonCheckEnvironmentService {
  /**
   * @param parts - the process runner, the toolchain, the cache directory and the time limit.
   */
  constructor(private readonly parts: IPythonCheckEnvironmentParts) {}

  /**
   * Prepares and locks the target's check environment, or says why its checks do not run.
   *
   * @param request - the writer, the prepared SDK and whether the build is offline.
   * @param collector - receives the `Toolchain/NotFound` or `Toolchain/EnvironmentUnavailable`
   *   diagnostic of an environment that could not be had.
   * @returns the lease; the caller must `release` it once the checks end.
   */
  async prepare(
    request: ICheckEnvironmentRequest,
    collector: DiagnosticCollector,
  ): Promise<ICheckEnvironmentLease> {
    const isNeeded = request.writer.checkCommands.some(({ toolchain }) =>
      checkEnvironmentToolchains.includes(toolchain),
    );
    if (!isNeeded) {
      return this.toLease(CheckEnvironmentState.notNeeded, null);
    }
    try {
      return await this.prepareNeeded(request);
    } catch (error) {
      if (error instanceof ToolchainNotFoundException) {
        warnTargetNotChecked(request, error.message, collector, error.diagnosticCode);
        return this.toLease(
          CheckEnvironmentState.notChecked,
          request.isWarningSilenced === true
            ? error.message
            : `${error.toolchain.tool} was not found`,
        );
      }
      if (!(error instanceof CheckEnvironmentUnavailableException)) {
        throw error;
      }
      return this.reportUnavailable(request, error, collector);
    }
  }

  /**
   * Resolves uv and pyright, then installs or reuses the environment and links the SDK into it.
   *
   * @throws ToolchainNotFoundException when uv, or npm for a pyright install, is not found.
   * @throws CheckEnvironmentUnavailableException when something is not cached offline, or an install
   *   or the link fails.
   */
  private async prepareNeeded(request: ICheckEnvironmentRequest): Promise<ICheckEnvironmentLease> {
    const uv = this.parts.toolchainService.resolve(ToolchainKind.uv);
    const pyright = await this.ensurePyright(request.isOffline);
    const directory = join(
      this.parts.cacheDirectory,
      pythonCheckCacheFolder,
      await this.computeKey(request.sdkPath),
    );
    await mkdir(directory, { recursive: true });
    const release = await acquireCheckEnvironmentLock(directory, () =>
      this.parts.listener.onWaitingForLock(directory),
    );
    try {
      await this.ensureVenv(uv, directory, request);
      const pythonInterpreter = join(directory, checkVenvFolder, checkVenvPythonPath);
      await this.linkSdk(pythonInterpreter, request.sdkPath);
      return {
        state: CheckEnvironmentState.ready,
        environment: { pythonInterpreter, pyright },
        uncheckedReason: null,
        release,
      };
    } catch (error) {
      await release();
      throw error;
    }
  }

  /**
   * Finds the pinned pyright, installing it online when it is not there: `STAINLEX_TOOLCHAIN_PYRIGHT`
   * when set, else the pinned npm package in the user cache. The one resolution every Python check
   * uses, the build's, the diff's and the integrated-tree check's.
   *
   * @param isOffline - whether installing is refused.
   * @returns its entry point or executable.
   * @throws ToolchainNotFoundException when npm is not found for the install, or the variable names no file.
   * @throws CheckEnvironmentUnavailableException when it is not cached offline, or the install fails.
   */
  async ensurePyright(isOffline: boolean): Promise<string> {
    const { toolchainService } = this.parts;
    const found = toolchainService.resolvePinnedPyright();
    if (found !== null) {
      return found;
    }
    if (isOffline) {
      throw new CheckEnvironmentUnavailableException(
        `pyright ${pyrightGoldenToolchainVersion} is not in the cache, ${offlineHint}`,
        true,
      );
    }
    await this.installPyright();
    const installed = toolchainService.resolvePinnedPyright();
    if (installed === null) {
      throw new CheckEnvironmentUnavailableException(
        `${installFailedReason}: npm installed no pyright ${pyrightGoldenToolchainVersion}`,
        false,
      );
    }
    return installed;
  }

  /**
   * Installs the pinned pyright with stainlex's npm into a fresh sibling of its directory, then
   * renames it into place.
   *
   * @throws ToolchainNotFoundException when npm is not found.
   * @throws CheckEnvironmentUnavailableException when npm fails.
   * @remarks
   * A build that raced this one may have renamed its own install into place first: that one is kept,
   * and this one's staging directory is deleted.
   */
  private async installPyright(): Promise<void> {
    const { toolchainService } = this.parts;
    const node = toolchainService.resolve(ToolchainKind.nodePackage);
    const npm = toolchainService.resolve(ToolchainKind.npm);
    const directory = toolchainService.resolvePinnedPyrightDirectory();
    await mkdir(dirname(directory), { recursive: true });
    const staging = await mkdtemp(join(dirname(directory), `${pyrightGoldenToolchainVersion}-`));
    try {
      await this.runInstallStep(
        'npm install',
        node,
        [
          npm,
          'install',
          '--prefix',
          staging,
          '--save-exact',
          '--ignore-scripts',
          '--no-audit',
          '--no-fund',
          '--update-notifier=false',
          `${pyrightPackageName}@${pyrightGoldenToolchainVersion}`,
        ],
        staging,
      );
      await rename(staging, directory).catch(() => undefined);
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Installs the venv when its marker is missing, then writes the marker.
   *
   * @param uv - uv's executable.
   * @param directory - the environment's folder, locked.
   * @param request - the SDK and whether installing is refused.
   */
  private async ensureVenv(
    uv: string,
    directory: string,
    request: ICheckEnvironmentRequest,
  ): Promise<void> {
    const markerPath = join(directory, checkEnvironmentMarkerName);
    if (existsSync(markerPath)) {
      return;
    }
    if (request.isOffline) {
      throw new CheckEnvironmentUnavailableException(
        `its check environment is not in the cache, ${offlineHint}`,
        true,
      );
    }
    const venv = join(directory, checkVenvFolder);
    await this.runInstallStep(
      'uv venv',
      uv,
      ['venv', '--clear', ...(await this.readPythonArguments(request.sdkPath)), venv],
      directory,
    );
    await this.runInstallStep(
      'uv pip install',
      uv,
      [
        'pip',
        'install',
        '--python',
        join(venv, checkVenvPythonPath),
        '-r',
        await this.writeCheckRequirements(directory, request.sdkPath),
        '-r',
        join(request.sdkPath, 'pyproject.toml'),
        '--extra',
        checkEnvironmentExtra,
        // Compiled once here, in parallel, not by every first import in pyright's and mypy's runs.
        '--compile-bytecode',
      ],
      directory,
    );
    await writeFile(markerPath, `${pyrightGoldenToolchainVersion}\n`, 'utf8');
  }

  /**
   * Writes the SDK's `requirements-dev.lock` into the environment's folder as the requirements to install: every
   * locked version, less the editable SDK and `pythonCheckUnneededPackages` (task 1353, design 3 §9.4).
   *
   * @param directory - the environment's folder, locked.
   * @param sdkPath - the prepared SDK.
   * @returns the written file.
   * @throws CheckEnvironmentUnavailableException when the SDK has no lock.
   */
  private async writeCheckRequirements(directory: string, sdkPath: string): Promise<string> {
    const lockPath = join(sdkPath, devLockFileName);
    if (!existsSync(lockPath)) {
      throw new CheckEnvironmentUnavailableException(
        `${installFailedReason}: the SDK has no ${devLockFileName}`,
        false,
      );
    }
    const requirements = (await readFile(lockPath, 'utf8'))
      .split('\n')
      // A pin starts its line with its name; the header, `-e`, blank and `# via` lines do not.
      .filter((line) => lockPinPattern.test(line))
      .filter((line) => !pythonCheckUnneededPackages.includes(line.split('==')[0] ?? ''));
    const requirementsPath = join(directory, checkRequirementsFileName);
    await writeFile(requirementsPath, `${requirements.join('\n')}\n`, 'utf8');
    return requirementsPath;
  }

  /**
   * Picks the venv's Python from the SDK's `.python-version`, by its minor (`3.9.18` is `3.9`), so a
   * seeded or already installed patch release serves.
   *
   * @param sdkPath - the prepared SDK.
   * @returns `--python <minor>`, or none when the SDK pins no Python, for uv's default.
   */
  private async readPythonArguments(sdkPath: string): Promise<readonly string[]> {
    const path = join(sdkPath, pythonVersionFileName);
    const version = existsSync(path) ? (await readFile(path, 'utf8')).trim() : null;
    return version === null ? [] : ['--python', version.split('.').slice(0, 2).join('.')];
  }

  /**
   * Links the SDK's `src` into the venv, replacing the last build's link.
   *
   * @param pythonInterpreter - the venv's Python.
   * @param sdkPath - the prepared SDK.
   */
  private async linkSdk(pythonInterpreter: string, sdkPath: string): Promise<void> {
    const outcome = await this.runInstallStep(
      'the venv Python',
      pythonInterpreter,
      ['-I', '-c', purelibQuery],
      dirname(pythonInterpreter),
    );
    await writeFile(
      join(outcome.stdout.trim(), checkedSdkLinkName),
      `${join(sdkPath, 'src')}\n`,
      'utf8',
    );
  }

  /**
   * Keys the environment by the SDK's `pyproject.toml` and lock.
   *
   * @param sdkPath - the prepared SDK.
   * @returns the first {@link checkEnvironmentKeyLength} hex characters of the SHA-256 of each key
   *   file there, with its name.
   */
  private async computeKey(sdkPath: string): Promise<string> {
    const hash = createHash('sha256').update(`${checkEnvironmentRecipe}\0`);
    for (const name of checkEnvironmentKeyFiles) {
      const path = join(sdkPath, name);
      if (existsSync(path)) {
        hash.update(`\0${name}\0`).update(await readFile(path));
      }
    }
    return hash.digest('hex').slice(0, checkEnvironmentKeyLength);
  }

  /**
   * Runs one install command, and turns its failure into the environment's.
   *
   * @param label - what the command is, for the message.
   * @param command - the executable.
   * @param args - its arguments.
   * @param cwd - its working directory.
   * @returns how it ended, when it exited `0`.
   * @throws CheckEnvironmentUnavailableException when it did not.
   */
  private async runInstallStep(
    label: string,
    command: string,
    args: readonly string[],
    cwd: string,
  ): Promise<IChildProcessOutcome> {
    const outcome = await this.parts.processRunner.run({
      command,
      args,
      cwd,
      environment: {},
      timeoutMs: this.parts.timeoutMs,
      outputLimitChars: checkEnvironmentOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    if (outcome.exitCode === 0 && !outcome.timedOut) {
      return outcome;
    }
    const ending =
      outcome.spawnError ??
      (outcome.timedOut ? 'timed out' : `exited with code ${String(outcome.exitCode)}`);
    throw new CheckEnvironmentUnavailableException(
      `${installFailedReason}: ${label} ${ending}\n${outcome.output.replace(/\r\n?/gu, '\n').trim()}`,
      false,
    );
  }

  /**
   * Reports an environment that could not be had: an Error under `--offline` with a cold cache, so the
   * target is not written; otherwise a Warning, so it is written unchecked.
   */
  private reportUnavailable(
    request: ICheckEnvironmentRequest,
    error: CheckEnvironmentUnavailableException,
    collector: DiagnosticCollector,
  ): ICheckEnvironmentLease {
    if (request.isOffline && error.isCacheCold) {
      collector.add({
        code: error.diagnosticCode,
        severity: DiagnosticSeverity.error,
        message: `The ${request.writer.target} SDK was not checked: ${error.message}.`,
        location: { spec: null, config: null, surface: null },
        target: request.writer.target,
        fix: null,
      });
      return this.toLease(CheckEnvironmentState.unavailable, null);
    }
    warnTargetNotChecked(request, error.message, collector, error.diagnosticCode);
    return this.toLease(
      CheckEnvironmentState.notChecked,
      request.isWarningSilenced === true ? error.message : installFailedReason,
    );
  }

  /**
   * A lease that holds no environment and no lock.
   */
  private toLease(
    state: CheckEnvironmentState,
    uncheckedReason: string | null,
  ): ICheckEnvironmentLease {
    return { state, environment: null, uncheckedReason, release: () => Promise.resolve() };
  }
}
