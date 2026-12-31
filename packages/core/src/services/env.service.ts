import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { denoCacheLayout, denoPins } from '@stainlex/monitor';
import {
  awsRegionVariable,
  runnerEnvironmentVariables,
  s3StoreVariables,
} from '@stainlex/monitor-runners';
import { postmanConverterCacheFolder, postmanConverterVersion } from '@stainlex/postman';

import { isolatedEnvironmentKeys } from '../constants/isolated-environment-keys.constant.js';
import { statusAdminKeyVariable } from '../constants/status-admin-client.constant.js';
import { importKeyVariables } from '../constants/import-key-variables.constant.js';

/** The port `monitor serve` listens on when `PORT` is not set: Cloud Run's default (G16). */
const defaultServePort = 8080;

/** The folder stainlex keeps its cache in, under the platform's cache root (release 0.1, D-6). */
const cacheFolderName = 'stainlex';

/**
 * The only reader of the process environment in stainlex (conventions §3).
 *
 * @remarks
 * Stainlex declares no environment variables of its own in M0, so there is no `env.schema.ts` yet.
 * What it does need is to start child processes, such as a target's test command, with the
 * environment it was started with plus a few variables of its own, and that read belongs here and
 * nowhere else.
 */
export class EnvService {
  /**
   * Reads the directory Deno keeps its cache in (`STAINLEX_DENO_DIR`), which the script sandbox and
   * the Docker image share (F48, tasks 957 and 945).
   *
   * @returns the variable's value, or the `deno-dir` folder of the cache directory (where
   *   `stainlex monitor setup` seeds it) when it is unset or empty.
   */
  resolveDenoDirectory(): string {
    const configured = process.env.STAINLEX_DENO_DIR;
    return configured === undefined || configured === ''
      ? join(this.resolveCacheDirectory(), denoCacheLayout.denoDirectory)
      : configured;
  }

  /**
   * Reads the directory `stainlex postman setup` installs the pinned converter into and `postman generate` loads it
   * from (`STAINLEX_POSTMAN_CONVERTER_DIR`, F49 design §2.5, D161).
   *
   * @returns the variable's value, or `postman-converter/<pinned version>` under the cache directory when it is unset
   *   or empty.
   */
  resolvePostmanConverterDirectory(): string {
    return (
      this.readSetVariable('STAINLEX_POSTMAN_CONVERTER_DIR') ??
      join(this.resolveCacheDirectory(), postmanConverterCacheFolder, postmanConverterVersion)
    );
  }

  /**
   * Reads the Postman collection `stainlex postman push` updates when `--collection` is not given
   * (`POSTMAN_COLLECTION_UID`, F49 design 2 §5.1, names page §2).
   *
   * @returns the variable's value, or `null` when it is unset or empty.
   */
  resolvePostmanCollectionUid(): string | null {
    return this.readSetVariable('POSTMAN_COLLECTION_UID');
  }

  /**
   * Reads the Postman API key `stainlex postman push` sends, from the variable `--api-key-env` names (default
   * `POSTMAN_API_KEY`, F49 design 2 §5.2).
   *
   * @param variableName - the variable that holds the key.
   * @returns the key, or `null` when the variable is unset or empty. The caller never prints, logs or writes it.
   */
  resolvePostmanApiKey(variableName: string): string | null {
    return this.readSetVariable(variableName);
  }

  /**
   * Reads the URL `stainlex monitor setup` downloads the pinned Deno zip from (`STAINLEX_DENO_RELEASE_URL`, D-7), a
   * mirror of the release for a network that cannot reach GitHub.
   *
   * @returns the variable's value without a trailing slash, or the pinned `denoPins.releaseUrl` when it is unset or
   *   empty. The zip is still checked against its pinned SHA-256, whatever serves it.
   */
  resolveDenoReleaseUrl(): string {
    return (
      this.readSetVariable('STAINLEX_DENO_RELEASE_URL')?.replace(/\/+$/u, '') ?? denoPins.releaseUrl
    );
  }

  /**
   * Reads the registry `deno cache` fetches the script libraries from (`NPM_CONFIG_REGISTRY`, D-7), so a mirror the
   * user exports reaches Deno and is the one setup announces.
   *
   * @returns the variable's value, or `null` when it is unset or empty, meaning npm's own registry.
   */
  resolveNpmRegistry(): string | null {
    return this.readSetVariable('NPM_CONFIG_REGISTRY');
  }

  /**
   * Tells which kind of shell the user is likely to paste a command into.
   *
   * @returns `true` everywhere but Windows, and on Windows in Git Bash or another MSYS shell, which
   *   sets `MSYSTEM`; `false` for PowerShell and `cmd`.
   */
  isPosixShell(): boolean {
    return process.platform !== 'win32' || this.readSetVariable('MSYSTEM') !== null;
  }

  /**
   * Resolves the directory stainlex keeps its writable state in, such as conformance builds, so no
   * command writes under its own installed package (release 0.1, D-6).
   *
   * @returns `STAINLEX_CACHE_DIR` when it is set and not empty, resolved to an absolute path against
   *   the working directory once here, so every consumer gets the same directory whatever its own
   *   working directory; otherwise `stainlex` under the platform's cache root: `%LOCALAPPDATA%` on
   *   Windows, `~/Library/Caches` on macOS, and `$XDG_CACHE_HOME` or `~/.cache` elsewhere.
   * @remarks
   * The directory is not created here: whoever writes under it creates what it needs.
   */
  resolveCacheDirectory(): string {
    const configured = this.readSetVariable('STAINLEX_CACHE_DIR');
    return configured === null
      ? join(this.resolvePlatformCacheRoot(), cacheFolderName)
      : resolve(configured);
  }

  /**
   * Reads the port `monitor serve` listens on (`PORT`, which Cloud Run sets, G16).
   *
   * @returns the variable as a port number, or {@link defaultServePort} when it is unset or not a whole number from 0 to 65535.
   */
  resolvePort(): number {
    const configured = process.env.PORT;
    const port = Number(configured);
    const isPort =
      configured !== undefined &&
      configured !== '' &&
      Number.isInteger(port) &&
      port >= 0 &&
      port <= 65_535;
    return isPort ? port : defaultServePort;
  }

  /**
   * Reads the SMTP URL an email channel names (`smtp: "{{env.NAME}}"`, M17 design §5.5).
   *
   * @param variableName - the environment variable the channel names.
   * @returns the variable's value, which carries credentials and is never logged or reported, or `null` when it is
   *   unset or empty.
   */
  resolveSmtpUrl(variableName: string): string | null {
    return this.readSetVariable(variableName);
  }

  /**
   * Reads the named environment every check of a serverless deploy runs against (`STAINLEX_MONITOR_ENVIRONMENT`).
   *
   * @returns the variable's value, or `null` when it is unset or empty, so each check uses its own.
   */
  resolveMonitorEnvironmentName(): string | null {
    const name = process.env[runnerEnvironmentVariables.environment];
    return name === undefined || name === '' ? null : name;
  }

  /**
   * Reads the location a monitor run reports (`STAINLEX_MONITOR_LOCATION`).
   *
   * @returns the variable's value, or `null` when it is unset or empty, so the run reports `default`.
   */
  resolveMonitorLocation(): string | null {
    const location = process.env[runnerEnvironmentVariables.location];
    return location === undefined || location === '' ? null : location;
  }

  /**
   * Reads where a monitor run keeps its history when `--history` is not given (`STAINLEX_MONITOR_HISTORY`, M17
   * appendix §C.1): how Cloud Run's `monitor serve` is given it.
   *
   * @returns the variable's value, or `null` when it is unset or empty, so no history is kept.
   */
  resolveMonitorHistory(): string | null {
    return this.readSetVariable(runnerEnvironmentVariables.history);
  }

  /**
   * Reads the variables of the S3 history store's endpoint, keys and region (`STAINLEX_MONITOR_S3_ENDPOINT` and the key pair,
   * M17 design 2 §7.4): how the S3 client reaches an S3-compatible store.
   *
   * @returns each of the four that is set and not empty, by name; none when the default AWS endpoint is used.
   */
  resolveMonitorS3Variables(): Readonly<Record<string, string>> {
    return this.readSetVariables([
      runnerEnvironmentVariables.s3Endpoint,
      runnerEnvironmentVariables.s3AccessKeyId,
      runnerEnvironmentVariables.s3SecretAccessKey,
      runnerEnvironmentVariables.s3Region,
    ]);
  }

  /**
   * Reads the variables the status page's three stores are opened with (F50, appendix §B, X-1): the endpoint, key pair and region
   * of the page's store, of the backup store and of the monitor's history, and the `AWS_REGION` for those without one.
   *
   * @returns each one that is set and not empty, by name.
   */
  resolveStatusStoreVariables(): Readonly<Record<string, string>> {
    return this.readSetVariables([
      awsRegionVariable,
      ...Object.values(s3StoreVariables).flatMap(
        ({ endpoint, accessKeyId, secretAccessKey, region }) => [
          endpoint,
          accessKeyId,
          secretAccessKey,
          region,
        ],
      ),
    ]);
  }

  /**
   * Reads the API key that a `status` command calls the admin with (`STAINLEX_STATUS_TOKEN`, F50, appendix §C).
   *
   * @returns the key, or `null` when it is unset or empty. It is a secret: never print it.
   */
  resolveStatusAdminKey(): string | null {
    return this.readSetVariable(statusAdminKeyVariable);
  }

  /**
   * Reads the API key that `status import` reads an account with, such as `STATUSPAGE_API_KEY` (F50, appendix §C).
   *
   * @param source - the service. Each has a variable of its own, so that no key goes to another one.
   * @returns the key, or `null` when it is unset or empty. It is a secret: never print it, and keep it in memory only.
   */
  resolveImportKey(source: keyof typeof importKeyVariables): string | null {
    return this.readSetVariable(importKeyVariables[source]);
  }

  /**
   * Reads where a monitor run rewrites the dashboard site when `--dashboard` is not given
   * (`STAINLEX_MONITOR_DASHBOARD`, M17 design §4.7): how Cloud Run's `monitor serve` is given it.
   *
   * @returns the variable's value, or `null` when it is unset or empty, so no dashboard is written.
   */
  resolveMonitorDashboard(): string | null {
    return this.readSetVariable(runnerEnvironmentVariables.dashboard);
  }

  /**
   * Reads stainlex's own environment, for a front end whose inputs arrive there, such as the CI
   * action's `INPUT_*` variables (F40).
   *
   * @returns a copy of the process environment.
   * @remarks
   * A copy, like {@link resolveChildEnvironment}: what the caller does with it never changes the
   * process environment.
   */
  resolveProcessEnvironment(): NodeJS.ProcessEnv {
    return { ...process.env };
  }

  /**
   * Builds the environment for a child process.
   *
   * @param variables - variables to set for the child, overriding inherited ones of the same name.
   * @returns stainlex's own environment with `variables` applied on top.
   * @remarks
   * A new object every call: the process environment itself is never modified, so one child's
   * variables cannot leak into the next child or into stainlex.
   */
  resolveChildEnvironment(variables: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
    return { ...process.env, ...variables };
  }

  /**
   * Builds the environment for an isolated child process, such as a conformance driver (D70 layer
   * 4).
   *
   * @param variables - the child's own variables, which win over a kept one of the same name.
   * @returns only {@link isolatedEnvironmentKeys} from stainlex's own environment, under the
   *   spelling it has there (Windows writes `Path`), plus `variables`.
   * @remarks
   * The keys are matched case-insensitively, because Windows treats `Path` and `PATH` as one
   * variable; a kept key that `variables` sets under any spelling is dropped, so the child gets one. Nothing else of stainlex's environment reaches the child, so a proxy or a
   * `NODE_OPTIONS` hook set for stainlex cannot change what a scenario observes.
   */
  resolveIsolatedEnvironment(variables: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
    const requestKeys = Object.keys(variables).map((key) => key.toUpperCase());
    const keptEntries = Object.entries(process.env).filter(([key]) => {
      const upperCaseKey = key.toUpperCase();
      return isolatedEnvironmentKeys.includes(upperCaseKey) && !requestKeys.includes(upperCaseKey);
    });
    return { ...Object.fromEntries(keptEntries), ...variables };
  }

  /**
   * Sets one variable of stainlex's own environment, so every later read sees it.
   *
   * @param name - the variable.
   * @param value - its value.
   * @remarks
   * The one write to the process environment, and only for a value stainlex resolved for itself
   * before anything reads it: the CI action names the check toolchain it installed
   * (`STAINLEX_TOOLCHAIN_NODE_MODULES`, M6 task 596) before any check runs. Children built by the
   * methods above inherit it like any other variable.
   */
  assignProcessVariable(name: string, value: string): void {
    process.env[name] = value;
  }

  /**
   * Resolves the platform's per-user cache root (D-6).
   *
   * @returns `%LOCALAPPDATA%` on Windows (`~/AppData/Local` when it is unset), `~/Library/Caches` on
   *   macOS, and `$XDG_CACHE_HOME` or `~/.cache` on every other platform.
   */
  private resolvePlatformCacheRoot(): string {
    if (process.platform === 'win32') {
      return this.readSetVariable('LOCALAPPDATA') ?? join(homedir(), 'AppData', 'Local');
    }
    if (process.platform === 'darwin') {
      return join(homedir(), 'Library', 'Caches');
    }
    return this.readSetVariable('XDG_CACHE_HOME') ?? join(homedir(), '.cache');
  }

  /**
   * Reads several variables of stainlex's own environment.
   *
   * @param names - the variables.
   * @returns each one that is set and not empty, by name.
   */
  private readSetVariables(names: readonly string[]): Readonly<Record<string, string>> {
    return Object.fromEntries(
      names.flatMap((name) => {
        const value = this.readSetVariable(name);
        return value === null ? [] : [[name, value]];
      }),
    );
  }

  /**
   * Reads one variable of stainlex's own environment, treating an empty value as unset.
   *
   * @param name - the variable.
   * @returns its value, or `null` when it is unset or empty.
   */
  private readSetVariable(name: string): string | null {
    const value = process.env[name];
    return value === undefined || value === '' ? null : value;
  }
}
