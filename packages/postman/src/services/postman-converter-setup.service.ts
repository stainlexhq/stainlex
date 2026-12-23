import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { DomainException } from '@stainlex/diagnostics';
import { isForeignDirectory, replaceDirectory } from '@stainlex/monitor';
import {
  type IChildProcessOutcome,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  npmCiArguments,
  npmCiOutputLimitChars,
  npmCiTimeoutMs,
  npmInstallDirectoryName,
  npmRegistryQueryArguments,
  pinnedConverterDirectory,
  pinnedConverterFileNames,
  postmanConverterMarkerName,
  postmanConverterPackageName,
  postmanConverterVersion,
} from '../constants/postman-converter-setup.constant.js';
import { PostmanConverterSetupFailedException } from '../exceptions/postman-converter-setup-failed.exception.js';
import type { IPostmanConverterSetupEnvironment } from '../interfaces/i-postman-converter-setup-environment.js';
import type { IPostmanConverterSetupListener } from '../interfaces/i-postman-converter-setup-listener.js';
import type { IPostmanConverterSetupOutcome } from '../interfaces/i-postman-converter-setup-outcome.js';
import { computePinnedSetupKey, readSetupMarker } from './postman-converter-marker.function.js';

/** A URL's user name and password (`//user:secret@`), which no message may carry. */
const urlCredentialsPattern = /(?<scheme>[a-z][\w+.-]*:\/\/)[^\s/]+@/giu;

/** A URL's query and fragment, which may carry a token, up to the next space or quote. */
const urlQueryPattern = /(?<base>[a-z][\w+.-]*:\/\/[^\s?#"']*)[?#][^\s"']*/giu;

/**
 * Installs the pinned `openapi-to-postmanv2` into the stainlex cache (`stainlex postman setup`, design §2.5, D161,
 * D163): the only Postman code that reaches the network to install anything (P8).
 *
 * @remarks
 * - The two pinned files are copied into a fresh directory beside the target. npm is asked there which registry it
 *   will fetch from (`npm config get registry`, local), which is announced without credentials; then `npm ci`
 *   installs from the lock alone: no install script, and npm refuses any tarball whose integrity differs. Both run
 *   through the npm toolchain on stainlex's own Node, with `NPM_CONFIG_REGISTRY` passed when set.
 * - The installed converter's `package.json` must name the pin; only then is the directory renamed into place, and the
 *   marker (the lock's SHA-256) is written last, so a failure never leaves a trusted cache.
 * - A target whose marker matches runs nothing. A target that exists and is not one setup made is refused, never
 *   deleted (monitor's `isForeignDirectory`).
 * - Every failure is a {@link PostmanConverterSetupFailedException}, a file-system one included, its URLs stripped of
 *   credentials.
 */
export class PostmanConverterSetupService {
  /**
   * @param processRunner - runs npm; production binds core's `ChildProcessService`.
   * @param toolchain - resolves stainlex's Node and npm's CLI script (`STAINLEX_TOOLCHAIN_NPM`).
   * @param environment - the converter directory and the registry, as core's `EnvService` resolves them.
   * @param pinnedDirectory - the directory holding the pinned `package.json` and lock; {@link pinnedConverterDirectory}
   *   unless a spec passes its own.
   */
  constructor(
    private readonly processRunner: IProcessRunner,
    private readonly toolchain: IToolchain,
    private readonly environment: IPostmanConverterSetupEnvironment,
    private readonly pinnedDirectory: string = pinnedConverterDirectory,
  ) {}

  /**
   * Installs the pinned converter, or confirms it already is.
   *
   * @param listener - hears the registry before `npm ci` starts.
   * @returns the directory, the registry announced, and whether it was already set up.
   * @throws PostmanConverterSetupFailedException for a target setup did not create, a registry that is not an http or
   *   https URL, a failed npm, an installed version that is not the pin, or a file-system fault; nothing is trusted
   *   after it.
   */
  async setUp(listener: IPostmanConverterSetupListener): Promise<IPostmanConverterSetupOutcome> {
    const { converterDirectory } = this.environment;
    const setupKey = computePinnedSetupKey(this.pinnedDirectory);
    if ((await readSetupMarker(converterDirectory)) === setupKey) {
      return { converterDirectory, registryUrl: null, isAlreadySetUp: true };
    }
    const ownEntries = [...pinnedConverterFileNames, npmInstallDirectoryName];
    if (await isForeignDirectory(converterDirectory, ownEntries)) {
      throw new PostmanConverterSetupFailedException(
        `${converterDirectory} exists and is not a directory stainlex set up (no ${postmanConverterMarkerName}); it was left as it is. Move it away, or set STAINLEX_POSTMAN_CONVERTER_DIR to another directory.`,
        [converterDirectory],
      );
    }
    try {
      const registryUrl = await this.installIntoPlace(setupKey, listener);
      return { converterDirectory, registryUrl, isAlreadySetUp: false };
    } catch (error) {
      this.throwSetupFailure(error);
    }
  }

  /**
   * Installs into a fresh directory beside the target, renames it into place, then writes the marker, the last write.
   *
   * @param setupKey - the pinned lock's SHA-256, which the marker holds.
   * @param listener - hears the registry before `npm ci` starts.
   * @returns the registry announced, once the converter is in place and marked; the fresh directory is removed
   *   whatever happens.
   */
  private async installIntoPlace(
    setupKey: string,
    listener: IPostmanConverterSetupListener,
  ): Promise<string> {
    const { converterDirectory } = this.environment;
    await mkdir(dirname(converterDirectory), { recursive: true });
    const freshDirectory = await mkdtemp(`${converterDirectory}.tmp-`);
    try {
      await Promise.all(
        pinnedConverterFileNames.map((fileName) =>
          copyFile(join(this.pinnedDirectory, fileName), join(freshDirectory, fileName)),
        ),
      );
      const registryUrl = await this.resolveAnnouncedRegistry(freshDirectory);
      listener.onFetch(registryUrl);
      this.requireNpmSuccess(await this.runNpm(npmCiArguments, freshDirectory), 'npm ci');
      await this.requirePinnedVersion(freshDirectory);
      await replaceDirectory(freshDirectory, converterDirectory);
      await writeFile(join(converterDirectory, postmanConverterMarkerName), setupKey);
      return registryUrl;
    } finally {
      await rm(freshDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Asks npm, in the install directory, which registry `npm ci` will fetch from, and maps it to what setup announces:
   * its scheme, host and path, with no user name, password, query or fragment.
   *
   * @param freshDirectory - the install directory, so npm reads the same configuration `npm ci` will.
   * @returns the announced URL.
   * @throws PostmanConverterSetupFailedException when npm fails, or the registry is not an http or https URL; its
   *   value is not echoed, since it may hold a token.
   */
  private async resolveAnnouncedRegistry(freshDirectory: string): Promise<string> {
    const outcome = await this.runNpm(npmRegistryQueryArguments, freshDirectory);
    this.requireNpmSuccess(outcome, 'npm config get registry');
    const registry = outcome.stdout.trim();
    const url = URL.canParse(registry) ? new URL(registry) : null;
    if (url === null || !['http:', 'https:'].includes(url.protocol)) {
      throw new PostmanConverterSetupFailedException(
        'the registry npm would fetch from (NPM_CONFIG_REGISTRY or .npmrc) is not an http or https URL; nothing was fetched.',
      );
    }
    return `${url.protocol}//${url.host}${url.pathname}`;
  }

  /**
   * Runs npm's CLI script on stainlex's Node in the install directory, with `NPM_CONFIG_REGISTRY` when set.
   *
   * @param args - npm's arguments.
   * @param cwd - the install directory.
   * @returns how it ended.
   */
  private runNpm(args: readonly string[], cwd: string): Promise<IChildProcessOutcome> {
    const { npmRegistry } = this.environment;
    return this.processRunner.run({
      command: this.toolchain.resolve(ToolchainKind.nodePackage),
      args: [this.toolchain.resolve(ToolchainKind.npm), ...args],
      cwd,
      environment: npmRegistry === null ? {} : { NPM_CONFIG_REGISTRY: npmRegistry },
      timeoutMs: npmCiTimeoutMs,
      outputLimitChars: npmCiOutputLimitChars,
      isEnvironmentIsolated: false,
    });
  }

  /**
   * Checks the installed converter's `package.json` names the pin.
   *
   * @param installDirectory - the directory `npm ci` installed into.
   * @returns once the installed version is {@link postmanConverterVersion}.
   * @throws PostmanConverterSetupFailedException naming the installed version, or that none can be read (missing,
   *   not JSON, or no string `version`).
   */
  private async requirePinnedVersion(installDirectory: string): Promise<void> {
    const manifestPath = join(
      installDirectory,
      npmInstallDirectoryName,
      postmanConverterPackageName,
      'package.json',
    );
    const installed = await this.readInstalledVersion(manifestPath);
    if (installed !== postmanConverterVersion) {
      const found = installed === null ? 'no readable version' : `version ${installed}`;
      throw new PostmanConverterSetupFailedException(
        `npm ci installed ${found} of ${postmanConverterPackageName}, not the pinned ${postmanConverterVersion}.`,
      );
    }
  }

  /**
   * Reads the version an installed `package.json` names.
   *
   * @param manifestPath - the installed converter's `package.json`.
   * @returns its `version`, or `null` when the file is missing, is not JSON, or has no string `version`.
   */
  private async readInstalledVersion(manifestPath: string): Promise<string | null> {
    const text = await readFile(manifestPath, 'utf8').catch(() => null);
    let manifest: unknown = null;
    try {
      manifest = text === null ? null : JSON.parse(text);
    } catch {
      return null;
    }
    if (
      typeof manifest === 'object' &&
      manifest !== null &&
      'version' in manifest &&
      typeof manifest.version === 'string'
    ) {
      return manifest.version;
    }
    return null;
  }

  /**
   * Refuses an npm run that did not end well.
   *
   * @param outcome - the process's exit and output.
   * @param commandName - `npm ci` or `npm config get registry`, for the message.
   * @returns once npm exited `0`.
   * @throws PostmanConverterSetupFailedException naming why it did not start, its time limit, or its exit and the
   *   first line of its error output, every URL in it stripped of credentials.
   */
  private requireNpmSuccess(outcome: IChildProcessOutcome, commandName: string): void {
    const { spawnError, timedOut, exitCode, signal, stderr } = outcome;
    let failure: string | null = null;
    if (spawnError !== null) {
      failure = `${commandName} did not start: ${spawnError}`;
    } else if (timedOut) {
      failure = `${commandName} ran past ${String(npmCiTimeoutMs)} ms and was stopped.`;
    } else if (exitCode !== 0) {
      const firstLine = stderr
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line !== '');
      failure = `${commandName} exited with ${String(exitCode ?? signal)}: ${firstLine ?? 'no output'}`;
    }
    if (failure !== null) {
      const redacted = failure
        .replace(urlCredentialsPattern, '$<scheme>')
        .replace(urlQueryPattern, '$<base>');
      throw new PostmanConverterSetupFailedException(redacted);
    }
  }

  /**
   * Throws what setup throws for what the install threw: a `DomainException` unchanged, a file-system fault
   * (a system error, carrying a `syscall`: `EACCES`, `ENOSPC`, `EPERM`, `EBUSY` and the like) as `Postman/ConverterSetupFailed` naming only the directory and
   * the code, anything else unchanged as an internal fault.
   *
   * @param error - what the install threw.
   * @throws always.
   */
  private throwSetupFailure(error: unknown): never {
    const isFileSystemFault =
      !(error instanceof DomainException) &&
      error instanceof Error &&
      'syscall' in error &&
      'code' in error &&
      typeof error.code === 'string';
    if (!isFileSystemFault) {
      throw error;
    }
    const { converterDirectory } = this.environment;
    throw new PostmanConverterSetupFailedException(
      `${converterDirectory} or the directory beside it could not be written (${String(error.code)}); nothing was trusted.`,
      [converterDirectory],
    );
  }
}
