import type { ISdkModel } from '@stainlex/sdk-model';

import type { IConformanceBuildVariant } from '../interfaces/i-conformance-build-variant.js';
import type { IConformanceOverlayDefault } from '../interfaces/i-conformance-overlay-default.js';
import type { IConformancePrepareCommand } from '../interfaces/i-conformance-prepare-command.js';
import type { IConformancePythonEnvironment } from '../interfaces/i-conformance-python-environment.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IToolCommand } from '../interfaces/i-tool-command.js';

/**
 * A target's conformance driver: the program that runs a scenario's calls through one generated SDK
 * and reports how each ended.
 *
 * @remarks
 * Declared in writer-kit so each target ships its driver within the placement rules, without
 * importing the conformance package (D69). For each build variant the runner builds every fixture
 * with that variant's target options, writes the driver beside the fixture's SDK and runs its prepare
 * commands once; then it runs each scenario once per run variant (port v2, M5 task 402).
 */
export interface IConformanceDriver {
  /** The target name this driver answers to, e.g. `typescript`; the same as its writer's. */
  readonly target: string;
  /**
   * The config target the runner's overlay writes and builds, when the driver's key is not one: the
   * `mcp` driver is keyed `mcp` but builds `typescript` (D177). Absent for a driver whose `target`
   * is the config target. Fixtures are still built under `.fixtures/<target>-<variant>/`.
   */
  readonly buildTarget?: string;
  /**
   * The targets written beside this driver's own SDK, such as `['go']` for the CLI driver (D177).
   * Each is built under its own driver's `sdkDirectoryName` and `fixtureOverlayDefault`, with that
   * driver's build variant of the same name as this driver's selected one; a driver that lacks it is
   * `ConformanceBuildVariantUnknownException`. Absent for a driver with none.
   */
  readonly dependencyTargets?: readonly string[];
  /**
   * The folder under the fixture root that the fixture's SDK is written to, such as `sdk`, which the
   * driver's files reference (M5 task 402 fix round). The runner reads it too, so the fixture's own
   * workspace file never decides where the SDK goes.
   */
  readonly sdkDirectoryName: string;
  /**
   * The ways each scenario is replayed against one built fixture, such as Python's `sync` and
   * `async`; `['default']` for a driver with one. Never empty; each name is unique and kebab-case,
   * because it ends a result id. Every run variant's command runs on one toolchain: the runner
   * resolves the executable once, from the first.
   */
  readonly runVariants: readonly string[];
  /**
   * The ways each fixture is built, such as Go's `v1` and `v2`; one `default` variant with no
   * target options for a driver with one. Never empty; each name is unique and kebab-case, because
   * it names a folder, `.fixtures/<target>-<name>/`.
   */
  readonly buildVariants: readonly IConformanceBuildVariant[];
  /**
   * A target key the runner gives a fixture that sets none of the keys the default stands in for,
   * such as Go's module path; absent for a driver that needs none. Written beside the overlay's
   * `package_name`, never over the fixture's own.
   *
   * @param fixture - the fixture's folder name.
   */
  readonly fixtureOverlayDefault?: (fixture: string) => IConformanceOverlayDefault;
  /**
   * The npm packages the fixture's SDK and the driver import, such as TypeScript's `ws`, `@types/ws`
   * and `standardwebhooks`; absent for a driver that needs none. The runner links each, from
   * stainlex's own installation, into `<fixture root>/node_modules/` before the build, so the
   * compile and the run resolve it wherever the fixtures are built, with no `node_modules` above
   * them (release 0.1, D-6).
   */
  readonly installedPackageNames?: readonly string[];
  /**
   * The commands that prepare the driver with the fixture's SDK, run in order, once per fixture
   * build, in the fixture root, each on the executable its `toolchain` resolves to; the first that
   * fails ends the preparation.
   *
   * @param resolveInstalledPath - finds a package, or a file inside one, in stainlex's own
   *   installation, for an argument that must name an installed path (such as a type root).
   * @param isOffline - whether `conformance --offline` is on: outside a checkout, only what is already
   *   in the cache may be used, and a cache probe (`IConformancePrepareCommand.cacheMissPattern`) says
   *   whether it is (M18 task 1355).
   * @returns the commands; empty for a target that runs its sources directly, or whose environment
   *   the runner prepares (`resolveCachedEnvironment`). For `nodePackage` a command is a package bin
   *   specifier, resolved like a check command and run with its `args`; for any other toolchain the
   *   toolchain's executable is run with its `args` alone.
   */
  prepareCommands(
    resolveInstalledPath: (specifier: string) => string,
    isOffline: boolean,
  ): readonly IConformancePrepareCommand[];
  /**
   * The Python environment the runner prepares for each fixture before the prepare commands, outside a
   * stainlex source checkout (M18 task 1355, design 3 §9.5); absent for a driver that needs none.
   *
   * @returns the environment, or `null` in a checkout, where the driver builds from the seeded caches.
   */
  resolveCachedEnvironment?(): IConformancePythonEnvironment | null;
  /**
   * The driver's files.
   *
   * @param model - the SDK model of the fixture's SDK.
   * @returns the files, with paths relative to the fixture root, beside the SDK's folder.
   */
  files(model: ISdkModel): readonly IOutputFile[];
  /**
   * The command that runs the driver for one scenario under one run variant.
   *
   * @param directory - the fixture root, as an absolute operating-system path.
   * @param runVariant - one of `runVariants`.
   * @returns an absolute script, run on the executable its `toolchain` resolves to (for
   * `nodePackage`, the `--runtime` when one is given), or, for `builtBinary`, a program a prepare
   * command built. The runner appends `<input.json>` and `<report.json>`: the driver reads its input
   * from the first and writes its report to the second.
   */
  runCommand(directory: string, runVariant: string): IToolCommand;
}
