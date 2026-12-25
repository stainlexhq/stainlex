import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IConformanceDriver,
  type IConformanceOverlayDefault,
  type IConformancePrepareCommand,
  type IOutputFile,
  type IToolCommand,
  type IToolEnvironmentVariable,
  goCacheMissPattern,
  singleConformanceRunVariants,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  defaultGoToolchain,
  goConformanceBuildVariants,
  goDriverBinaryName,
  goDriverModulePath,
  goEnvironmentFilePath,
  goFixtureModulePathPrefix,
  goOfflineVariables,
  goPackageEnvironment,
  goSdkDirectoryName,
} from '../constants/go-conformance-driver.constant.js';
import { goTarget, runtimeModulePath } from '../constants/go-target.constant.js';
import type { IGoConformanceDriverParts } from '../interfaces/i-go-conformance-driver-parts.js';
import type { IGoEnvironmentFile } from '../interfaces/i-go-environment-file.js';

/** This package's `conformance/` folder, which holds the driver templates, from `src/services/` or `dist/services/`. */
const templateDirectory = fileURLToPath(new URL('../../conformance/', import.meta.url));

/** The driver templates, the same for every SDK and surface: the entry point, then its helpers. */
const templateNames: readonly string[] = ['main.go', 'support.go', 'content.go'];

/** The repository root, from `src/services/` or `dist/services/`: where the seed files and the module cache are. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** A line break as Windows, old Mac or POSIX tools write it. */
const lineBreakPattern = /\r\n?/g;

/**
 * The Go target's conformance driver (F20; M4 task 326, M5 task 461): a Go program generated from
 * the SDK model for each fixture and surface, `main.go` with `support.go`, `content.go` and `calls.go`, compiled once per fixture
 * build and run per scenario as a built binary (controller ruling ON-11, `ToolchainKind.builtBinary`).
 *
 * @remarks
 * - Each fixture is built twice, `v1` and `v2` (`goConformanceBuildVariants`); `main.go`,
 *   `support.go` and `content.go` are the same for both, and `calls.go` (`GoDriverFileService`) holds what differs.
 * - The driver module requires the SDK and replaces it with `../sdk-go` (its `sdkDirectoryName`).
 *   The compile is offline, with the variables of `tools/seeds/go-environment.json` (the
 *   repo-local `GOMODCACHE`, its `file://` `GOPROXY`, `GOSUMDB=off`, `GOFLAGS=-mod=mod` and
 *   `GOWORK=off`), and on the `GOTOOLCHAIN` the module is given, `local` by default (task 402's `env`).
 * - It runs the `await`, `withResponse`, `concurrent` and `abortAfterMs` modes; `pages` and
 *   `iterateAll` on a paginated method (task 452); `downloadToFile` on a raw response (task 457),
 *   writing `download.bin` in the run's folder; `consumeStream` on a streaming method, read with
 *   `Next` and `Current` and closed, after `breakAfter` items when given (task 456). Each mode on
 *   another method is a fault naming it. Any unknown input key, argument or option is a fault too,
 *   never silently ignored.
 */
export class GoConformanceDriver implements IConformanceDriver {
  readonly target = goTarget;

  /** {@inheritDoc IConformanceDriver.sdkDirectoryName} */
  readonly sdkDirectoryName = goSdkDirectoryName;

  /** {@inheritDoc IConformanceDriver.runVariants} */
  readonly runVariants = singleConformanceRunVariants;

  /** {@inheritDoc IConformanceDriver.buildVariants} */
  readonly buildVariants = goConformanceBuildVariants;

  /**
   * @param parts - the module path, source and driver-file services.
   * @param goToolchain - the `GOTOOLCHAIN` the driver compiles on; {@link defaultGoToolchain},
   *   `local`, by default.
   * @param repositoryDirectory - the folder holding `tools/seeds/` and `.cache/`; the repository
   *   root this file sits in by default. Without `.cache/` there, as in the installed package, the
   *   compile uses the user's own Go environment (`goPackageEnvironment`).
   */
  constructor(
    private readonly parts: IGoConformanceDriverParts,
    private readonly goToolchain: string = defaultGoToolchain,
    private readonly repositoryDirectory: string = repositoryRoot,
  ) {}

  /**
   * {@inheritDoc IConformanceDriver.fixtureOverlayDefault}
   *
   * @remarks
   * `go_module_path_override`, `<prefix><fixture>`, for a fixture with none of the three keys
   * `ModulePathService` reads, so a fixture with no `targets.go` section builds for Go.
   */
  readonly fixtureOverlayDefault = (fixture: string): IConformanceOverlayDefault => ({
    keyPath: ['options', 'go_module_path_override'],
    value: `${goFixtureModulePathPrefix}${fixture}`,
    unlessSet: [['module_path'], ['production_repo'], ['options', 'go_module_path_override']],
  });

  /**
   * {@inheritDoc IConformanceDriver.prepareCommands}
   *
   * @remarks
   * One command, `go -C conformance build -o ../build/driver[.exe] .`, run in the fixture root: in a
   * source checkout (the repository root holds `.cache/`) against the seeded module proxy; outside one,
   * from the installed package, on the user's own Go environment with `goPackageEnvironment`, online on
   * first use (M18 task 1355, design 3 §9.5). Under `--offline` outside a checkout, Go may use only its
   * module cache (`GOPROXY=off`), and a cache probe, `go -C conformance list -deps .`, runs first: it
   * loads the module graph the compile loads, where `go mod download all` passed on a cache the SDK's
   * own checks had warmed yet the compile still needed a module (`gjson`'s `pretty@v1.2.0`, M18 task 1355).
   *
   * @param _resolveInstalledPath - unused: Go is not a Node package.
   * @param isOffline - whether `conformance --offline` is on; a checkout is offline either way. Off
   *   by default.
   */
  prepareCommands(
    _resolveInstalledPath?: (specifier: string) => string,
    isOffline = false,
  ): readonly IConformancePrepareCommand[] {
    const isSourceCheckout = this.isSourceCheckout();
    const env = [
      ...(isSourceCheckout ? this.resolveGoEnvironment() : goPackageEnvironment),
      ...(!isSourceCheckout && isOffline ? goOfflineVariables : []),
      { name: 'GOTOOLCHAIN', value: this.goToolchain },
    ];
    const build: IConformancePrepareCommand = {
      command: 'go',
      toolchain: ToolchainKind.go,
      args: ['-C', 'conformance', 'build', '-o', `../build/${goDriverBinaryName}`, '.'],
      env,
    };
    if (isSourceCheckout || !isOffline) {
      return [build];
    }
    const probe: IConformancePrepareCommand = {
      command: 'go',
      toolchain: ToolchainKind.go,
      args: ['-C', 'conformance', 'list', '-deps', '.'],
      env,
      cacheMissPattern: goCacheMissPattern,
    };
    return [probe, build];
  }

  /**
   * Whether the driver runs in a stainlex source checkout with the module cache it builds from: the
   * seed file and its `GOMODCACHE`. The installed package carries neither (ruling on task 1355, Q4); a
   * checkout missing one builds the way the package does (fix round 1).
   */
  private isSourceCheckout(): boolean {
    const environmentFile = join(this.repositoryDirectory, goEnvironmentFilePath);
    if (!existsSync(environmentFile)) {
      return false;
    }
    const { repositoryPaths } = JSON.parse(
      readFileSync(environmentFile, 'utf8'),
    ) as IGoEnvironmentFile;
    return existsSync(join(this.repositoryDirectory, repositoryPaths.GOMODCACHE));
  }

  /**
   * Reads the offline variables from the file the Go seed reads too (`tools/seeds/go-environment.json`),
   * so the two cannot drift.
   *
   * @returns `GOMODCACHE`, resolved against the repository root, `GOPROXY`, the `file://` URL of the
   *   proxy inside it (relative to `GOMODCACHE`), then the fixed values, in the file's order.
   */
  private resolveGoEnvironment(): IToolEnvironmentVariable[] {
    const environmentFile = join(this.repositoryDirectory, goEnvironmentFilePath);
    const { repositoryPaths, moduleCacheFileUrls, values } = JSON.parse(
      readFileSync(environmentFile, 'utf8'),
    ) as IGoEnvironmentFile;
    const moduleCache = join(this.repositoryDirectory, repositoryPaths.GOMODCACHE);
    return [
      ...Object.entries(repositoryPaths).map(([name, path]) => ({
        name,
        value: join(this.repositoryDirectory, path),
      })),
      ...Object.entries(moduleCacheFileUrls).map(([name, path]) => ({
        name,
        value: pathToFileURL(join(moduleCache, path)).href,
      })),
      ...Object.entries(values).map(([name, value]) => ({ name, value })),
    ];
  }

  /** {@inheritDoc IConformanceDriver.files} */
  files(model: ISdkModel): readonly IOutputFile[] {
    const { modulePath, goVersion } = this.parts.modulePathService.requireModuleIdentity(
      model.goTarget,
    );
    return [
      { path: 'conformance/go.mod', content: this.buildGoMod(modulePath, goVersion) },
      ...templateNames.map((name) => ({
        path: `conformance/${name}`,
        content: this.buildTemplate(name, modulePath),
      })),
      {
        path: 'conformance/calls.go',
        content: this.parts.goDriverFileService.buildCallsFile(model, modulePath),
      },
    ];
  }

  /** {@inheritDoc IConformanceDriver.runCommand} */
  runCommand(directory: string): IToolCommand {
    return {
      command: join(directory, 'build', goDriverBinaryName),
      toolchain: ToolchainKind.builtBinary,
      args: [],
    };
  }

  /** The driver module's `go.mod`: the SDK, replaced by the fixture's own. */
  private buildGoMod(modulePath: string, goVersion: string): string {
    return [
      `module ${goDriverModulePath}`,
      '',
      `go ${goVersion}`,
      '',
      `require ${modulePath} v0.0.0`,
      '',
      `replace ${modulePath} => ../${this.sdkDirectoryName}`,
      '',
    ].join('\n');
  }

  /** One template, importing the SDK by its module path. */
  private buildTemplate(name: string, modulePath: string): string {
    const template = readFileSync(join(templateDirectory, name), 'utf8').replace(
      lineBreakPattern,
      '\n',
    );
    return this.parts.goSourceService.sortImportGroups(
      template.replaceAll(runtimeModulePath, modulePath),
    );
  }
}
