import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import { pythonCheckUnneededPackages } from '@stainlex/target-python';
import { pyrightGoldenToolchainVersion, ToolchainKind } from '@stainlex/writer-kit';

import {
  checkedSdkLinkName,
  checkEnvironmentExtra,
  checkEnvironmentInstallFailedReason,
  checkEnvironmentOfflineHint,
  checkRequirementsFileName,
  devLockFileName,
  checkEnvironmentKeyFiles,
  checkEnvironmentRecipe,
  checkEnvironmentToolchains,
  checkVenvFolder,
  checkVenvPythonPath,
  conformanceEnvironmentRecipe,
  pyrightPackageName,
  pythonCheckCacheFolder,
  pythonConformanceCacheFolder,
  pythonVersionFileName,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ICheckEnvironmentLease } from '../interfaces/i-check-environment-lease.js';
import type { ICheckEnvironmentRequest } from '../interfaces/i-check-environment-request.js';
import type { IConformanceEnvironmentRequest } from '../interfaces/i-conformance-environment-request.js';
import type { IPythonCheckEnvironmentParts } from '../interfaces/i-python-check-environment-parts.js';
import { warnTargetNotChecked } from './check-environment-warning.function.js';
import { PythonVenvService } from './python-venv.service.js';

/** A `requirements-dev.lock` pin line: a normalised name, then `==`. */
const lockPinPattern = /^[a-z0-9][a-z0-9.-]*==/u;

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
 * - Outside a stainlex source checkout it also prepares the Python conformance drivers' environments
 *   (`prepareConformance`, M18 task 1355), with the same cache, lock, marker and link.
 */
export class PythonCheckEnvironmentService {
  /**
   * @param parts - the process runner, the toolchain, the cache directory and the time limit.
   * @param pythonVenvService - keys, locks, installs and links each environment.
   */
  constructor(
    private readonly parts: IPythonCheckEnvironmentParts,
    private readonly pythonVenvService: PythonVenvService = new PythonVenvService(parts),
  ) {}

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
      await this.pythonVenvService.computeKey(
        request.sdkPath,
        checkEnvironmentRecipe,
        checkEnvironmentKeyFiles,
      ),
    );
    const release = await this.pythonVenvService.lockEnvironment(directory);
    try {
      await this.pythonVenvService.ensureInstalled(directory, request.isOffline, (venv) =>
        this.installCheckVenv(uv, venv, request.sdkPath),
      );
      const pythonInterpreter = join(directory, checkVenvFolder, checkVenvPythonPath);
      await this.pythonVenvService.writeLink(pythonInterpreter, checkedSdkLinkName, [
        join(request.sdkPath, 'src'),
      ]);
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
        `pyright ${pyrightGoldenToolchainVersion} is not in the cache, ${checkEnvironmentOfflineHint}`,
        true,
      );
    }
    await this.installPyright();
    const installed = toolchainService.resolvePinnedPyright();
    if (installed === null) {
      throw new CheckEnvironmentUnavailableException(
        `${checkEnvironmentInstallFailedReason}: npm installed no pyright ${pyrightGoldenToolchainVersion}`,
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
      await this.pythonVenvService.runInstallStep(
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
   * Prepares one Python conformance fixture's venv outside a stainlex source checkout (F20; M18 task
   * 1355, ruling Q1, design 3 §9.5).
   *
   * @param request - what the driver asks for, the fixture's SDK and root, and whether `--offline` is on.
   * @throws ToolchainNotFoundException when uv is not found.
   * @throws CheckEnvironmentUnavailableException when the environment is not cached under `--offline`
   *   (`isCacheCold`), or an install or the link fails.
   * @remarks
   * - **The shared environment.** `<cache>/python-conformance/<key>/venv`, keyed by the recipe, the
   *   leg's Python and requirements and the SDK's `pyproject.toml`: `uv venv --clear --python <leg>`,
   *   which may download a managed CPython (ruling Q2), then `uv pip install -r pyproject.toml` with the
   *   leg's requirements, once, online, under the environment's lock, then the marker.
   * - **The fixture's venv.** Every fixture's SDK is the same `acme` package and the fixtures run at
   *   once, so no one link in the shared venv serves them: each fixture gets `<root>/.venv` on the shared
   *   venv's Python, offline, whose `.pth` (`conformanceLinkName`) adds the shared venv's packages and
   *   links the SDK's `src`. The shared venv is never changed once marked, so it needs no lock after.
   */
  async prepareConformance(request: IConformanceEnvironmentRequest): Promise<void> {
    const uv = this.parts.toolchainService.resolve(ToolchainKind.uv);
    const { pythonVersion, requirements } = request.environment;
    const directory = join(
      this.parts.cacheDirectory,
      pythonConformanceCacheFolder,
      await this.pythonVenvService.computeKey(
        request.sdkPath,
        JSON.stringify({ recipe: conformanceEnvironmentRecipe, pythonVersion, requirements }),
        ['pyproject.toml'],
      ),
    );
    const release = await this.pythonVenvService.lockEnvironment(directory);
    try {
      await this.pythonVenvService.ensureInstalled(directory, request.isOffline, (venv) =>
        this.installConformanceVenv(uv, venv, request),
      );
    } finally {
      await release();
    }
    const { environment, sdkPath, fixtureRoot } = request;
    await this.pythonVenvService.createFixtureVenv(
      uv,
      join(directory, checkVenvFolder, checkVenvPythonPath),
      join(fixtureRoot, environment.venvDirectoryName),
      join(sdkPath, 'src'),
    );
  }

  /**
   * Installs a conformance environment's venv online: the leg's Python, which uv may download, then the
   * SDK's dependencies and the leg's requirements.
   *
   * @param uv - uv's executable.
   * @param venv - the venv's folder, inside the locked environment folder.
   * @param request - the leg and the fixture's SDK.
   */
  private async installConformanceVenv(
    uv: string,
    venv: string,
    { environment, sdkPath }: IConformanceEnvironmentRequest,
  ): Promise<void> {
    const directory = dirname(venv);
    await this.pythonVenvService.runInstallStep(
      'uv venv',
      uv,
      ['venv', '--clear', '--python', environment.pythonVersion, venv],
      directory,
    );
    await this.pythonVenvService.runInstallStep(
      'uv pip install',
      uv,
      [
        'pip',
        'install',
        '--python',
        join(venv, checkVenvPythonPath),
        '-r',
        join(sdkPath, 'pyproject.toml'),
        ...environment.requirements,
        '--compile-bytecode',
      ],
      directory,
    );
  }

  /**
   * Installs a check environment's venv: the SDK's Python, then its lock and dependencies.
   *
   * @param uv - uv's executable.
   * @param venv - the venv's folder, inside the locked environment folder.
   * @param sdkPath - the prepared SDK.
   */
  private async installCheckVenv(uv: string, venv: string, sdkPath: string): Promise<void> {
    const directory = dirname(venv);
    await this.pythonVenvService.runInstallStep(
      'uv venv',
      uv,
      ['venv', '--clear', ...(await this.readPythonArguments(sdkPath)), venv],
      directory,
    );
    await this.pythonVenvService.runInstallStep(
      'uv pip install',
      uv,
      [
        'pip',
        'install',
        '--python',
        join(venv, checkVenvPythonPath),
        '-r',
        await this.writeCheckRequirements(directory, sdkPath),
        '-r',
        join(sdkPath, 'pyproject.toml'),
        '--extra',
        checkEnvironmentExtra,
        // Compiled once here, in parallel, not by every first import in pyright's and mypy's runs.
        '--compile-bytecode',
      ],
      directory,
    );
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
        `${checkEnvironmentInstallFailedReason}: the SDK has no ${devLockFileName}`,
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
      request.isWarningSilenced === true ? error.message : checkEnvironmentInstallFailedReason,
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
