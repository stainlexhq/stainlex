import { type IConformanceDriver, ToolchainKind } from '@stainlex/writer-kit';

import { ConformanceRuntimeInvalidException } from '../exceptions/conformance-runtime-invalid.exception.js';
import { UncompiledBinaryDriverException } from '../exceptions/uncompiled-binary-driver.exception.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';

/**
 * The executable a driver's scenarios run on: its run command's toolchain resolved through `IToolchain`,
 * or, for a `nodePackage` driver, the `--runtime` when one is given (moved out of `ConformanceRunnerService`
 * in M18 task 1355). Every prepare command's toolchain is resolved too, so a missing Go or uv fails before
 * any fixture is built, and uv when the driver asks for a cached environment.
 *
 * @param parts - the runner's toolchain, built fixtures directory and installed-path lookup.
 * @param driver - the target's driver.
 * @param runtimeExecutable - the absolute `--runtime` path, or `null` when none was given.
 * @param isOffline - whether `--offline` is on, which the driver's prepare commands depend on.
 * @returns the absolute path of the executable, or `null` for a `builtBinary` driver.
 * @throws ToolchainNotFoundException when a toolchain is not installed.
 * @throws UncompiledBinaryDriverException when a built-binary driver has no prepare command and asks
 *   for no cached environment.
 * @throws ConformanceRuntimeInvalidException when `--runtime` is given for a driver that does not
 *   run on Node: the matrix of JS runtimes means nothing to it, and is never silently ignored (P1).
 * @remarks
 * The toolchain is read from the first run variant's command for the built fixtures directory: a
 * driver's run command names one toolchain whichever fixture and run variant it runs.
 */
export function resolveRunExecutable(
  parts: IConformanceRunnerParts,
  driver: IConformanceDriver,
  runtimeExecutable: string | null,
  isOffline: boolean,
): string | null {
  // The port promises at least one run variant.
  const [firstRunVariant = ''] = driver.runVariants;
  const { toolchain } = driver.runCommand(parts.builtFixturesDirectory, firstRunVariant);
  if (runtimeExecutable !== null && toolchain !== ToolchainKind.nodePackage) {
    throw new ConformanceRuntimeInvalidException(
      runtimeExecutable,
      `--runtime applies only to a driver that runs on Node, and the ${driver.target} driver runs on ${toolchain}`,
    );
  }
  const isPrepared = resolvePrepareToolchains(parts, driver, isOffline);
  if (toolchain === ToolchainKind.builtBinary) {
    if (!isPrepared) {
      throw new UncompiledBinaryDriverException(driver.target);
    }
    return null;
  }
  return runtimeExecutable ?? parts.toolchain.resolve(toolchain);
}

/**
 * Resolves the toolchain of each of a driver's prepare commands, and uv when the driver asks for a cached
 * environment (M18 task 1355).
 *
 * @param parts - the runner's toolchain and installed-path lookup.
 * @param driver - the target's driver.
 * @param isOffline - whether `--offline` is on.
 * @returns whether the driver prepares anything: a prepare command, or a cached environment.
 * @throws ToolchainNotFoundException when a toolchain is not installed.
 */
function resolvePrepareToolchains(
  parts: IConformanceRunnerParts,
  driver: IConformanceDriver,
  isOffline: boolean,
): boolean {
  const prepareCommands = driver.prepareCommands(
    (specifier) => parts.resolveInstalledPath(driver.target, specifier),
    isOffline,
  );
  const hasCachedEnvironment = (driver.resolveCachedEnvironment?.() ?? null) !== null;
  const prepareToolchains = [
    ...prepareCommands.map((prepareCommand) => prepareCommand.toolchain),
    ...(hasCachedEnvironment ? [ToolchainKind.uv] : []),
  ];
  for (const prepareToolchain of prepareToolchains) {
    parts.toolchain.resolve(prepareToolchain);
  }
  return prepareCommands.length > 0 || hasCachedEnvironment;
}
