import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import {
  defaultGoToolchain,
  goSdkDirectoryName,
  resolveGoSeedEnvironment,
} from '@stainlex/target-go/naming';
import {
  goTarget,
  type IConformanceBuildVariant,
  type IConformanceDriver,
  type IConformanceOverlayDefault,
  type IConformancePrepareCommand,
  type IOutputFile,
  type IToolCommand,
  type IToolEnvironmentVariable,
  singleConformanceRunVariants,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  cliBuildModfileName,
  cliBuildSumfileName,
  cliBuiltBinaryName,
  cliCommandMapFileName,
  cliDriverBinaryName,
  cliSdkDirectoryName,
  cliTarget,
} from '../constants/cli-target.constant.js';
import type { ICliConformanceParts } from '../interfaces/i-cli-conformance-parts.js';

/** This package's `conformance/` folder, which holds the driver program, from `src/services/` or `dist/services/`. */
const templateDirectory = fileURLToPath(new URL('../../conformance/', import.meta.url));

/** The repository root, from `src/services/` or `dist/services/`: where the seed files and the module cache are. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The driver program's module path: it never leaves the fixture, so it names no real host. */
const driverModulePath = 'stainlex.invalid/cli-conformance';

/** The owner of every fixture's CLI repository, which is never fetched. */
const cliFixtureOrganisation = 'example';

/** The header version of the files the driver only plans; it writes none that has a header. */
const driverGeneratorVersion = '';

/** A line break as Windows, old Mac or POSIX tools write it. */
const lineBreakPattern = /\r\n?/g;

/**
 * The CLI's conformance driver (F30; M8 task 728): a Go program that runs each scenario call through
 * the built CLI, as a subprocess, and reports how it ended.
 *
 * @remarks
 * - The Go SDK is written beside the CLI (`dependencyTargets`, seam S7), built with the Go variant of
 *   the same name as this driver's own, `v2`: the driver's variants are the Go SDK's surfaces.
 * - Its files, written into the fixture beside the SDKs, never into customer output (D177): the
 *   command map `conformance/cli-command-map.json`, which the driver program embeds; the program
 *   `conformance/main.go` and its `origin.go`; and `cli.go.mod`, with its `cli.go.sum`, the CLI's `go.mod` with
 *   the Go SDK replaced by its sibling folder, passed to `go build` as `-modfile` so the customer's own `go.mod`
 *   holds no local path.
 * - Two prepare commands, each `go build` on the seeded module cache, offline: the CLI into
 *   `build/cli`, then the driver into `build/driver`. Outside a stainlex source checkout there is no
 *   seeded cache and the build uses the user's own Go environment, online; there is no `--offline`
 *   handling, as the target is a preview.
 * - The driver runs `await` calls only, by argv from the command map, with `--base-url` the scripted
 *   server and `--format json`; any other mode, or an argument with no flag, is a driver fault, never skipped silently (P1). It
 *   reports the CLI's default origin as the one requested, because it cannot see the origin a
 *   subprocess would have asked for once `--base-url` replaces it. M10 task 818 writes the full driver.
 */
export class CliConformanceDriver implements IConformanceDriver {
  readonly target = cliTarget;

  /** {@inheritDoc IConformanceDriver.dependencyTargets} The Go SDK the CLI wraps. */
  readonly dependencyTargets: readonly string[] = [goTarget];

  readonly sdkDirectoryName = cliSdkDirectoryName;

  readonly runVariants: readonly string[] = singleConformanceRunVariants;

  /** One variant, named as the Go SDK's `v2`, so the dependency builds on that surface. */
  readonly buildVariants: readonly IConformanceBuildVariant[] = [{ name: 'v2', targetOptions: {} }];

  /**
   * @param goToolchain - the `GOTOOLCHAIN` the driver compiles on, or `null` for the Go driver's
   *   default.
   * @param repositoryDirectory - the folder holding `tools/seeds/` and `.cache/`, or `null` for the
   *   repository the driver ships in.
   * @param parts - the services its files are written with.
   */
  constructor(
    readonly goToolchain: string | null,
    readonly repositoryDirectory: string | null,
    private readonly parts: ICliConformanceParts,
  ) {}

  /**
   * {@inheritDoc IConformanceDriver.fixtureOverlayDefault}
   *
   * @remarks
   * `production_repo`, for a fixture with neither key the CLI's module path is read from: a CLI with no
   * path of its own is refused (`CLI/GoModuleUnresolved`, ruling R42). Not `go_module_path_override`,
   * which `Config/NotYetHonoured` refuses while the target is a preview.
   */
  readonly fixtureOverlayDefault = (fixture: string): IConformanceOverlayDefault => ({
    keyPath: ['production_repo'],
    value: `${cliFixtureOrganisation}/${fixture}-cli`,
    unlessSet: [['production_repo'], ['options', 'go_module_path_override']],
  });

  /**
   * {@inheritDoc IConformanceDriver.prepareCommands}
   *
   * @remarks
   * `go -C cli build -modfile=../cli.go.mod -o ../build/cli ./cmd/...`, which holds the CLI's one program, then
   * `go -C conformance build -o ../build/driver .`, in the fixture root.
   */
  prepareCommands(): readonly IConformancePrepareCommand[] {
    const env: IToolEnvironmentVariable[] = [
      ...(resolveGoSeedEnvironment(this.repositoryDirectory ?? repositoryRoot) ?? []),
      { name: 'GOTOOLCHAIN', value: this.goToolchain ?? defaultGoToolchain },
    ];
    return [
      {
        command: 'go',
        toolchain: ToolchainKind.go,
        args: [
          '-C',
          cliSdkDirectoryName,
          'build',
          `-modfile=../${cliBuildModfileName}`,
          '-o',
          `../build/${cliBuiltBinaryName}`,
          './cmd/...',
        ],
        env,
      },
      {
        command: 'go',
        toolchain: ToolchainKind.go,
        args: ['-C', 'conformance', 'build', '-o', `../build/${cliDriverBinaryName}`, '.'],
        env,
      },
    ];
  }

  /** {@inheritDoc IConformanceDriver.files} */
  files(model: ISdkModel): readonly IOutputFile[] {
    const context = this.parts.cliWriteContextService.buildContext(model, driverGeneratorVersion);
    const { goVersion, sdkModulePath } = context.identity;
    const goMod = this.parts.cliPackageFilesService.renderGoMod(context.identity);
    const [environment] = model.client.environments;
    return [
      {
        path: `conformance/${cliCommandMapFileName}`,
        content: `${JSON.stringify(this.parts.cliCommandMapService.buildCommandMap(context), null, 2)}\n`,
      },
      {
        path: cliBuildModfileName,
        content: `${goMod}\nreplace ${sdkModulePath} => ../${goSdkDirectoryName}\n`,
      },
      { path: cliBuildSumfileName, content: this.parts.cliPackageFilesService.renderGoSum([]) },
      {
        path: 'conformance/go.mod',
        content: `module ${driverModulePath}\n\ngo ${goVersion}\n`,
      },
      {
        path: 'conformance/main.go',
        content: readFileSync(join(templateDirectory, 'main.go'), 'utf8').replace(
          lineBreakPattern,
          '\n',
        ),
      },
      {
        path: 'conformance/origin.go',
        content: [
          '// The origin the CLI requests when it is not given --base-url (M8 task 728).',
          'package main',
          '',
          `const defaultOrigin = ${JSON.stringify(new URL(environment?.baseUrl ?? 'https://invalid').origin)}`,
          '',
        ].join('\n'),
      },
    ];
  }

  /** {@inheritDoc IConformanceDriver.runCommand} The driver program its prepare commands build. */
  runCommand(directory: string): IToolCommand {
    return {
      command: join(directory, 'build', cliDriverBinaryName),
      toolchain: ToolchainKind.builtBinary,
      args: [],
    };
  }
}
