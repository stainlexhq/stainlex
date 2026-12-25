import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import {
  goTarget,
  type IConformanceBuildVariant,
  type IConformanceDriver,
  type IConformancePrepareCommand,
  type IOutputFile,
  type IToolCommand,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  cliDriverBinaryName,
  cliSdkDirectoryName,
  cliTarget,
} from '../constants/cli-target.constant.js';

/**
 * The CLI's conformance driver (F30; M8 task 713): the scaffold of M10 task 817's driver, with the
 * names that task fixes and no program yet.
 *
 * @remarks
 * - The Go SDK is written beside the CLI (`dependencyTargets`, seam S7), and the driver runs as a
 *   built binary, as the Go driver does.
 * - It is not registered with the runner: it has no files and no prepare commands until M10 tasks
 *   817 and 818 write the driver program, its `cli-command-map.json` and its `v1`/`v2` variants.
 * - The Go toolchain and the repository folder are held for those prepare commands, as the Go
 *   driver holds them.
 */
export class CliConformanceDriver implements IConformanceDriver {
  readonly target = cliTarget;

  /** {@inheritDoc IConformanceDriver.dependencyTargets} The Go SDK the CLI wraps. */
  readonly dependencyTargets: readonly string[] = [goTarget];

  readonly sdkDirectoryName = cliSdkDirectoryName;

  readonly runVariants: readonly string[] = ['default'];

  readonly buildVariants: readonly IConformanceBuildVariant[] = [
    { name: 'default', targetOptions: {} },
  ];

  /**
   * @param goToolchain - the `GOTOOLCHAIN` the driver will compile on, or `null` for the Go driver's
   *   default.
   * @param repositoryDirectory - the folder holding `tools/seeds/` and `.cache/`, or `null` for the
   *   repository the driver ships in.
   */
  constructor(
    readonly goToolchain: string | null,
    readonly repositoryDirectory: string | null,
  ) {}

  /** {@inheritDoc IConformanceDriver.prepareCommands} None until M10 task 818's program. */
  prepareCommands(): readonly IConformancePrepareCommand[] {
    return [];
  }

  /** {@inheritDoc IConformanceDriver.files} None until M10 task 817's command map. */
  files(_model: ISdkModel): readonly IOutputFile[] {
    return [];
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
