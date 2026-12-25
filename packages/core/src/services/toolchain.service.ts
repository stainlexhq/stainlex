import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { denoCacheLayout, denoLambdaPlatform, denoPins } from '@stainlex/monitor';
import {
  executableSuffix,
  type IToolchain,
  pyrightGoldenToolchainVersion,
  ToolchainKind,
  UnresolvableToolchainException,
} from '@stainlex/writer-kit';

import {
  externalToolchains,
  gitForWindowsBashPath,
  npmCliScriptPaths,
  toolchainModulesVariable,
} from '../constants/external-toolchains.constant.js';
import {
  pyrightCacheFolder,
  pyrightEntryPath,
} from '../constants/python-check-environment.constant.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { IExternalToolchain } from '../interfaces/i-external-toolchain.js';
import type { EnvService } from './env.service.js';

/** The repository root, from `src/services/` or `dist/services/`: where `.cache/deno` is seeded. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * A path inside a `WindowsApps` directory: Windows puts App Execution Alias stubs there, such as the
 * `python.exe` that opens the Microsoft Store when Python is not installed.
 */
const appExecutionAliasPattern = /[\\/]WindowsApps[\\/]/i;

/**
 * Windows' `System32\bash.exe`: the WSL launcher, which runs a Linux distribution's bash (with its
 * own Node and package managers) rather than a bash for this checkout, so a `PATH` search skips it.
 */
const wslLauncherPattern = /[\\/]System32[\\/]bash(\.exe)?$/i;

/** The programs npm and Corepack install as command files on Windows. */
const nodeScriptKinds: readonly ToolchainKind[] = [ToolchainKind.pnpm, ToolchainKind.yarn];

/** The script a command file runs, relative to its own folder: `"%dp0%\node_modules\pnpm\bin\pnpm.mjs" %*`. */
const commandFileScriptPattern = /"%(?:~dp0|dp0%)\\?([^"%]+\.[cm]?js)"/;

/**
 * Resolves the executable each toolchain runs on (`IToolchain`).
 *
 * @remarks
 * - `nodePackage` is `process.execPath`: a TypeScript command runs on the Node that runs stainlex.
 * - `builtBinary` names no toolchain (its command is the program), so asking for it is a wiring
 *   fault in stainlex: `UnresolvableToolchainException`.
 * - `npm` is npm's CLI script, which the caller runs with the `nodePackage` Node: from
 *   `STAINLEX_TOOLCHAIN_NPM` when set, otherwise where a Node.js distribution keeps it beside that
 *   Node (`npmCliScriptPaths`). That is the npm bundled with the running Node, not a global npm
 *   the user upgraded separately. A script, not an executable, because Windows installs `npm` as a
 *   `.cmd` file that the process runner never starts.
 * - pnpm and Yarn come from `STAINLEX_TOOLCHAIN_PNPM` or `_YARN`, or `PATH`. Windows installs them as `.cmd`
 *   files, which are never started: the Node script such a file names is returned instead.
 * - Python, uv, Go and bash come from `STAINLEX_TOOLCHAIN_PYTHON`, `_UV`, `_GO` or `_BASH` when set, otherwise the
 *   first match on `PATH`. A variable that is set wins even when it names nothing, so a typo is
 *   reported rather than silently replaced by another install. On Windows the override must carry
 *   its extension (`python.exe`), or it names no file and throws.
 * - A zero-byte file or one under `WindowsApps` is a Microsoft Store alias stub, not a program: it is
 *   skipped, so a machine without Python is `Toolchain/NotFound` and not a failed spawn.
 * - The WSL launcher `System32\bash.exe` is skipped on `PATH` for the same reason. When `PATH` has no
 *   other bash, Git for Windows' own bash beside the `git` on `PATH` is used; without either, bash
 *   is `Toolchain/NotFound` naming `STAINLEX_TOOLCHAIN_BASH`. The variable still wins, whatever it
 *   names.
 * - Deno is looked for after its variable and before `PATH` where `stainlex monitor setup` writes it, under the
 *   cache directory for the pinned version and this host's platform and architecture
 *   (`denoCacheLayout`); only a file that is there counts. When neither it nor `PATH` has one, the Deno
 *   `pnpm seed:deno` put in the checkout's `.cache/deno` is the last resort, so the generated MCP server's checks
 *   reuse the one pinned Deno (`denoPins`, F31, D176).
 * - Nothing is spawned and the network is never read. A missing program is a
 *   `ToolchainNotFoundException`, never an `ENOENT` from a later spawn.
 */
export class ToolchainService implements IToolchain {
  /**
   * @param envService - the one reader of the process environment.
   * @param repositoryDirectory - the stainlex checkout, where `pnpm seed:deno` puts its Deno; defaults
   *   to the one this file sits in, which an installed package has no seed under.
   */
  constructor(
    private readonly envService: EnvService,
    private readonly repositoryDirectory: string = repositoryRoot,
  ) {}

  /**
   * {@inheritDoc IToolchain.resolveModulesDirectory}
   *
   * @remarks
   * From `STAINLEX_TOOLCHAIN_NODE_MODULES`, resolved against the working directory; unset or empty
   * is `null`. Like the other variables, a set value wins even when it names nothing, so a typo
   * surfaces as the package missing from that directory.
   */
  resolveModulesDirectory(): string | null {
    const named = this.envService.resolveChildEnvironment({})[toolchainModulesVariable];
    return named === undefined || named === '' ? null : resolve(named);
  }

  /**
   * Builds the toolchain `monitor bundle` reads: this one, except that Deno is the one the `aws-lambda` layer ships,
   * which runs on Linux x86-64 whatever machine builds the bundle.
   *
   * @returns a toolchain whose `deno` is {@link resolveLambdaLayerDeno}.
   */
  createLambdaLayerToolchain(): IToolchain {
    return {
      resolve: (kind) =>
        kind === ToolchainKind.deno ? this.resolveLambdaLayerDeno() : this.resolve(kind),
    };
  }

  /**
   * Resolves the Deno the `aws-lambda` layer ships.
   *
   * @returns `STAINLEX_TOOLCHAIN_DENO` when set (resolved as {@link resolve} does); otherwise where
   *   `stainlex monitor setup --platform linux-x64` puts it, `<cache>/<toolDirectory>/<version>/linux-x64/deno`,
   *   whether or not it exists: the bundle refuses a missing one and names the command.
   */
  private resolveLambdaLayerDeno(): string {
    const override = this.envService.resolveChildEnvironment({})[
      externalToolchains[ToolchainKind.deno].environmentVariable
    ];
    return override === undefined || override === ''
      ? join(
          this.envService.resolveCacheDirectory(),
          denoCacheLayout.toolDirectory,
          denoPins.version,
          denoLambdaPlatform,
          denoCacheLayout.executableName,
        )
      : this.resolve(ToolchainKind.deno);
  }

  /**
   * Resolves the pyright a build's Python checks run (M18 task 1350, ruling Q1): the pinned version,
   * never a pyright on `PATH`.
   *
   * @returns `STAINLEX_TOOLCHAIN_PYRIGHT` when set, resolved as {@link resolve} resolves it; else the
   *   pinned npm package's `index.js` under {@link resolvePinnedPyrightDirectory} when it is installed;
   *   else `null`, for the caller to install it.
   * @throws ToolchainNotFoundException when the variable is set and names no executable file.
   */
  resolvePinnedPyright(): string | null {
    const override = this.envService.resolveChildEnvironment({})[
      externalToolchains[ToolchainKind.pyright].environmentVariable
    ];
    if (override !== undefined && override !== '') {
      return this.resolve(ToolchainKind.pyright);
    }
    const installed = join(this.resolvePinnedPyrightDirectory(), pyrightEntryPath);
    return this.isNonEmptyFile(installed) ? installed : null;
  }

  /**
   * Names where the pinned pyright is installed for a build's Python checks.
   *
   * @returns `<cache>/pyright/<pyrightGoldenToolchainVersion>`, whether or not it exists.
   */
  resolvePinnedPyrightDirectory(): string {
    return join(
      this.envService.resolveCacheDirectory(),
      pyrightCacheFolder,
      pyrightGoldenToolchainVersion,
    );
  }

  /** {@inheritDoc IToolchain.resolve} */
  resolve(kind: ToolchainKind): string {
    if (kind === ToolchainKind.nodePackage) {
      return process.execPath;
    }
    if (kind === ToolchainKind.builtBinary) {
      throw new UnresolvableToolchainException(kind);
    }
    const toolchain = externalToolchains[kind];
    const environment = this.envService.resolveChildEnvironment({});
    const override = environment[toolchain.environmentVariable];
    if (kind === ToolchainKind.npm) {
      return this.resolveNpmScript(toolchain, override);
    }
    const found =
      override === undefined || override === ''
        ? this.searchPath(kind, toolchain, this.readPath(environment))
        : this.toExecutablePath(resolve(override));
    if (found === null) {
      throw new ToolchainNotFoundException(toolchain);
    }
    return found;
  }

  /**
   * Finds a toolchain on `PATH`; for bash, when `PATH` has none, the bash Git for Windows installs
   * beside the `git` on `PATH` (its default install puts only `Git\cmd` on `PATH`).
   *
   * @param kind - the toolchain.
   * @param toolchain - its program names.
   * @param pathValue - the `PATH` value.
   * @returns the absolute path of the executable, or `null` when there is none.
   */
  private searchPath(
    kind: ToolchainKind,
    toolchain: IExternalToolchain,
    pathValue: string,
  ): string | null {
    if (kind === ToolchainKind.deno) {
      return this.findDeno(toolchain, pathValue);
    }
    const names = toolchain.executableNames ?? [];
    const found = this.findOnPath(names, pathValue);
    if (found === null && nodeScriptKinds.includes(kind)) {
      return this.findCommandFileScript(names, pathValue);
    }
    if (found !== null || kind !== ToolchainKind.bash) {
      return found;
    }
    const git = this.findOnPath(['git'], pathValue);
    return git === null
      ? null
      : this.toExecutablePath(resolve(dirname(git), `${gitForWindowsBashPath}${executableSuffix}`));
  }

  /**
   * Finds Deno: where `stainlex monitor setup` puts it, then on `PATH`, then where `pnpm seed:deno` puts it in a
   * checkout.
   *
   * @param toolchain - its program names.
   * @param pathValue - the `PATH` value.
   * @returns the absolute path of the executable, or `null` when there is none.
   */
  private findDeno(toolchain: IExternalToolchain, pathValue: string): string | null {
    return (
      this.toExecutablePath(this.resolveSetupDenoPath()) ??
      this.findOnPath(toolchain.executableNames ?? [], pathValue) ??
      this.toExecutablePath(this.resolveSeededDenoPath())
    );
  }

  /**
   * Names where `stainlex monitor setup` puts the pinned Deno for this host.
   *
   * @returns `<cache>/<toolDirectory>/<version>/<platform>-<arch>/<executableName>[.exe]`, whether or not it exists.
   */
  private resolveSetupDenoPath(): string {
    return join(
      this.envService.resolveCacheDirectory(),
      denoCacheLayout.toolDirectory,
      denoPins.version,
      `${process.platform}-${process.arch}`,
      `${denoCacheLayout.executableName}${executableSuffix}`,
    );
  }

  /**
   * Names where `pnpm seed:deno` puts the pinned Deno in a stainlex checkout.
   *
   * @returns `<repository>/<seedDirectory>/<executableName>[.exe]`, whether or not it exists.
   */
  private resolveSeededDenoPath(): string {
    return join(
      this.repositoryDirectory,
      denoCacheLayout.seedDirectory,
      `${denoCacheLayout.executableName}${executableSuffix}`,
    );
  }

  /**
   * Finds the first of some program names in the `PATH` directories, in order, never the WSL
   * launcher.
   *
   * @param names - the program names, without a Windows extension.
   * @param pathValue - the `PATH` value.
   * @returns the absolute path of the first executable file, or `null` when none is there.
   */
  private findOnPath(names: readonly string[], pathValue: string): string | null {
    const directories = pathValue.split(delimiter).filter((directory) => isAbsolute(directory));
    for (const directory of directories) {
      for (const name of names) {
        const found = this.toExecutablePath(join(directory, `${name}${executableSuffix}`));
        if (found !== null && !wslLauncherPattern.test(found)) {
          return found;
        }
      }
    }
    return null;
  }

  /**
   * Finds the Node script a Windows command file runs, such as the `pnpm.cmd` that npm and Corepack
   * install: Windows cannot start such a file without a shell.
   *
   * @param names - the program names.
   * @param pathValue - the `PATH` value.
   * @returns the absolute path of the script the first command file names, or `null` when there is none.
   */
  private findCommandFileScript(names: readonly string[], pathValue: string): string | null {
    const directories = pathValue.split(delimiter).filter((directory) => isAbsolute(directory));
    for (const directory of directories) {
      for (const name of names) {
        const commandFile = join(directory, `${name}.cmd`);
        const text = this.isNonEmptyFile(commandFile) ? readFileSync(commandFile, 'utf8') : '';
        const script = commandFileScriptPattern.exec(text)?.[1];
        if (script !== undefined && this.isNonEmptyFile(join(directory, script))) {
          return join(directory, script);
        }
      }
    }
    return null;
  }

  /**
   * Finds npm's CLI script: the override when set, else the first of the distribution's places
   * beside the running Node.
   *
   * @param toolchain - npm's entry, for the exception.
   * @param override - `STAINLEX_TOOLCHAIN_NPM`, or `undefined` when unset.
   * @returns the absolute path of a non-empty file.
   * @throws ToolchainNotFoundException when the override names no file, or no place holds one.
   */
  private resolveNpmScript(toolchain: IExternalToolchain, override: string | undefined): string {
    const nodeDirectory = dirname(process.execPath);
    const candidates =
      override === undefined || override === ''
        ? npmCliScriptPaths.map((path) => resolve(nodeDirectory, path))
        : [resolve(override)];
    const found = candidates.find((candidate) => this.isNonEmptyFile(candidate));
    if (found === undefined) {
      throw new ToolchainNotFoundException(toolchain);
    }
    return found;
  }

  /**
   * Checks that a path is a file with content.
   *
   * @param candidate - an absolute path.
   * @returns `true` for a non-empty regular file.
   */
  private isNonEmptyFile(candidate: string): boolean {
    try {
      const stats = statSync(candidate);
      return stats.isFile() && stats.size > 0;
    } catch {
      return false;
    }
  }

  /**
   * Reads `PATH` under whichever spelling the platform gives it (Windows writes `Path`).
   *
   * @param environment - the process environment.
   * @returns the `PATH` value, empty when there is none.
   */
  private readPath(environment: NodeJS.ProcessEnv): string {
    const key = Object.keys(environment).find((name) => name.toUpperCase() === 'PATH');
    return key === undefined ? '' : (environment[key] ?? '');
  }

  /**
   * Checks that a path is an executable file and not a Microsoft Store alias stub.
   *
   * @param candidate - an absolute path.
   * @returns the path when it is a real file the process may execute, otherwise `null`.
   */
  private toExecutablePath(candidate: string): string | null {
    try {
      const stats = statSync(candidate);
      if (!stats.isFile() || stats.size === 0 || appExecutionAliasPattern.test(candidate)) {
        return null;
      }
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      return null;
    }
  }
}
