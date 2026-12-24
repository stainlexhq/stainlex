import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { type IChildProcessOutcome, pyrightGoldenToolchainVersion } from '@stainlex/writer-kit';

import {
  checkEnvironmentInstallFailedReason,
  devLockFileName,
  checkEnvironmentKeyLength,
  checkEnvironmentMarkerName,
  checkEnvironmentOfflineHint,
  checkEnvironmentOutputLimitChars,
  checkVenvFolder,
  checkVenvPythonPath,
  conformanceLinkName,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import type { IPythonCheckEnvironmentParts } from '../interfaces/i-python-check-environment-parts.js';
import { acquireCheckEnvironmentLock } from './check-environment-lock.function.js';
import { parseUvPythonList } from './uv-python-list.function.js';

/** A `requirements-dev.lock` pin line: a normalised name, then `==`. */
const lockPinPattern = /^[a-z0-9][a-z0-9.-]*==/u;

/** A final release's version, such as `3.14.3`; a pre-release (`3.14.0rc1`) does not match. */
const stableVersionPattern = /^\d+\.\d+\.(\d+)$/u;

/** The file a venv records its base Python in. */
const venvConfigName = 'pyvenv.cfg';

/** The `home = <folder of the base Python>` line of `pyvenv.cfg`. */
const venvHomePattern = /^home\s*=(.*)$/mu;

/** The variant of a regular CPython build, as uv lists it; free-threaded and debug builds are never picked. */
const defaultPythonVariant = 'default';

/** Asks a venv's Python where its packages go, so a link is written there. */
const purelibQuery = 'import sysconfig; print(sysconfig.get_path("purelib"))';

/**
 * The steps every cached Python environment is built with (M18 tasks 1350 and 1355): its key, its lock, its
 * install-once marker, its install commands and the `.pth` links written into a venv. Both of
 * `PythonCheckEnvironmentService`'s recipes, the check environment and the conformance environment, use them, so
 * the two share one mechanism.
 */
export class PythonVenvService {
  /**
   * @param parts - the process runner, the time limit and the lock listener.
   */
  constructor(private readonly parts: IPythonCheckEnvironmentParts) {}

  /**
   * Keys an environment by its recipe and the SDK files it is installed from.
   *
   * @param sdkPath - the prepared SDK.
   * @param recipe - how the environment is installed.
   * @param keyFiles - the SDK files whose bytes key it, in hashing order; a missing one is skipped.
   * @returns the first {@link checkEnvironmentKeyLength} hex characters of the SHA-256 of the recipe and
   *   each key file there, with its name.
   */
  async computeKey(sdkPath: string, recipe: string, keyFiles: readonly string[]): Promise<string> {
    const hash = createHash('sha256').update(`${recipe}\0`);
    for (const name of keyFiles) {
      const path = join(sdkPath, name);
      if (existsSync(path)) {
        hash.update(`\0${name}\0`).update(await readFile(path));
      }
    }
    return hash.digest('hex').slice(0, checkEnvironmentKeyLength);
  }

  /**
   * Creates an environment's folder and takes its lock, saying so when another build holds it.
   *
   * @param directory - the environment's folder.
   * @returns the lock's release.
   */
  async lockEnvironment(directory: string): Promise<() => Promise<void>> {
    await mkdir(directory, { recursive: true });
    return acquireCheckEnvironmentLock(directory, () =>
      this.parts.listener.onWaitingForLock(directory),
    );
  }

  /**
   * Installs an environment's venv when its marker is missing, or its base Python is gone (fix round 2), then
   * writes the marker.
   *
   * @param directory - the environment's folder, locked.
   * @param isOffline - whether installing is refused.
   * @param install - installs the venv at the path it is given.
   * @throws CheckEnvironmentUnavailableException when it is not cached and `isOffline` is on.
   */
  async ensureInstalled(
    directory: string,
    isOffline: boolean,
    install: (venv: string) => Promise<void>,
  ): Promise<void> {
    const markerPath = join(directory, checkEnvironmentMarkerName);
    const venv = join(directory, checkVenvFolder);
    if (existsSync(markerPath) && (await this.hasBasePython(venv))) {
      return;
    }
    // A venv whose base Python was removed (uv uninstalled it, a system upgrade) is rebuilt, not reused.
    await rm(markerPath, { force: true });
    if (isOffline) {
      throw new CheckEnvironmentUnavailableException(
        `its check environment is not in the cache, ${checkEnvironmentOfflineHint}`,
        true,
      );
    }
    await install(venv);
    await writeFile(markerPath, `${pyrightGoldenToolchainVersion}\n`, 'utf8');
  }

  /**
   * Whether a venv's base Python still exists: the `home` folder its `pyvenv.cfg` names (fix round 2).
   *
   * @param venv - the venv's folder.
   * @returns `false` when the venv has no `pyvenv.cfg`, it names no `home`, or that folder is gone.
   */
  private async hasBasePython(venv: string): Promise<boolean> {
    const configPath = join(venv, venvConfigName);
    if (!existsSync(configPath)) {
      return false;
    }
    const home = venvHomePattern.exec(await readFile(configPath, 'utf8'))?.[1]?.trim();
    return home !== undefined && existsSync(home);
  }

  /**
   * Picks the newest stable, regular CPython of a minor version, never a pre-release (fix round 1) nor a
   * free-threaded or debug build (fix round 2): uv's own request
   * `3.14` takes an installed `3.14.0rc1`, on which Pydantic v2 cannot define a model.
   *
   * @param uv - uv's executable.
   * @param minor - the Python minor, such as `3.14`.
   * @param cwd - where uv runs.
   * @returns the installed interpreter's path, the newest installed stable release, or else the version of the
   *   newest stable release uv would download, for `uv venv --python`.
   * @throws CheckEnvironmentUnavailableException when uv lists no stable release, installed or downloadable, or
   *   prints a list stainlex cannot read.
   */
  async selectStablePython(uv: string, minor: string, cwd: string): Promise<string> {
    const outcome = await this.runInstallStep(
      'uv python list',
      uv,
      ['python', 'list', minor, '--output-format', 'json'],
      cwd,
    );
    const stableEntries = parseUvPythonList(outcome.stdout)
      .filter(
        ({ implementation, version, variant }) =>
          implementation === 'cpython' &&
          variant === defaultPythonVariant &&
          stableVersionPattern.test(version),
      )
      .sort((left, right) => this.toPatch(right.version) - this.toPatch(left.version));
    const chosen = stableEntries.find(({ path }) => path !== null) ?? stableEntries[0];
    if (chosen === undefined) {
      throw new CheckEnvironmentUnavailableException(
        `${checkEnvironmentInstallFailedReason}: uv offers no stable CPython ${minor}, only pre-releases or none`,
        false,
      );
    }
    return chosen.path ?? chosen.version;
  }

  /**
   * Writes the SDK's `requirements-dev.lock` pins into an environment's folder: every locked version, less the
   * editable SDK and the packages given (task 1353, design 3 §9.4; fix round 1 for conformance's constraints).
   *
   * @param directory - the environment's folder, locked.
   * @param sdkPath - the prepared SDK.
   * @param excludedPackages - the normalised names whose pins are left out.
   * @param fileName - the file to write there.
   * @returns the written file.
   * @throws CheckEnvironmentUnavailableException when the SDK has no lock.
   */
  async writeLockedRequirements(
    directory: string,
    sdkPath: string,
    excludedPackages: readonly string[],
    fileName: string,
  ): Promise<string> {
    const lockPath = join(sdkPath, devLockFileName);
    if (!existsSync(lockPath)) {
      throw new CheckEnvironmentUnavailableException(
        `${checkEnvironmentInstallFailedReason}: the SDK has no ${devLockFileName}`,
        false,
      );
    }
    const pins = (await readFile(lockPath, 'utf8'))
      .split('\n')
      // A pin starts its line with its name; the header, `-e`, blank and `# via` lines do not.
      .filter((line) => lockPinPattern.test(line))
      .filter((line) => !excludedPackages.includes(line.split('==')[0] ?? ''));
    const requirementsPath = join(directory, fileName);
    await writeFile(requirementsPath, `${pins.join('\n')}\n`, 'utf8');
    return requirementsPath;
  }

  /** The patch number of a stable version (`3.14.3` is `3`). */
  private toPatch(version: string): number {
    return Number(stableVersionPattern.exec(version)?.[1]);
  }

  /**
   * Gives a conformance fixture its own venv, offline, on a shared environment's Python, and links the
   * shared venv's packages and the fixture's SDK into it (M18 task 1355): every fixture's SDK is the same
   * `acme` package and the fixtures run at once, so no one link in the shared venv serves them.
   *
   * @param uv - uv's executable.
   * @param sharedPython - the shared, installed venv's Python.
   * @param fixtureVenv - the fixture's venv folder, replaced if there.
   * @param sdkSource - the fixture SDK's `src`.
   */
  async createFixtureVenv(
    uv: string,
    sharedPython: string,
    fixtureVenv: string,
    sdkSource: string,
  ): Promise<void> {
    await this.runInstallStep(
      'uv venv',
      uv,
      [
        'venv',
        '--clear',
        '--offline',
        '--no-python-downloads',
        '--python',
        sharedPython,
        fixtureVenv,
      ],
      dirname(fixtureVenv),
    );
    // `addsitedir`, not a bare path, so the shared venv's own `.pth` files are read too.
    const sharedPurelib = await this.readPurelib(sharedPython);
    await this.writeLink(join(fixtureVenv, checkVenvPythonPath), conformanceLinkName, [
      `import site; site.addsitedir(${JSON.stringify(sharedPurelib)})`,
      sdkSource,
    ]);
  }

  /**
   * Writes a `.pth` link into a venv's packages, replacing the last one of that name: the checked SDK's
   * `src`, or a conformance fixture's shared packages and SDK.
   *
   * @param pythonInterpreter - the venv's Python.
   * @param linkName - the `.pth` file's name.
   * @param lines - its lines: a folder to add to the path, or an `import` line Python runs.
   */
  async writeLink(
    pythonInterpreter: string,
    linkName: string,
    lines: readonly string[],
  ): Promise<void> {
    await writeFile(
      join(await this.readPurelib(pythonInterpreter), linkName),
      `${lines.join('\n')}\n`,
      'utf8',
    );
  }

  /**
   * Asks a venv's Python where its packages go.
   *
   * @param pythonInterpreter - the venv's Python.
   * @returns its `purelib` folder.
   */
  async readPurelib(pythonInterpreter: string): Promise<string> {
    const outcome = await this.runInstallStep(
      'the venv Python',
      pythonInterpreter,
      ['-I', '-c', purelibQuery],
      dirname(pythonInterpreter),
    );
    return outcome.stdout.trim();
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
   * @remarks
   * It runs with stainlex's own environment, so uv's own variables (an index, a mirror, `UV_OFFLINE`)
   * reach it.
   */
  async runInstallStep(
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
      `${checkEnvironmentInstallFailedReason}: ${label} ${ending}\n${outcome.output.replace(/\r\n?/gu, '\n').trim()}`,
      false,
    );
  }
}
