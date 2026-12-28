import {
  cp,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import {
  isJsonObject,
  isJsonValue,
  stainlessWorkspaceFileName,
  stainlexConfigFileName,
  stainlexWorkspaceFileName,
  toPosixPath,
} from '@stainlex/config';
import { fixtureConfigName, runsDirectoryName } from '@stainlex/conformance';
import { DiagnosticSeverity, FailOnThreshold, type IDiagnostic } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import { YamlEditService } from '@stainlex/source-positions';
import {
  ConformanceSeedMissingException,
  type IConformanceDriver,
  type IConformancePrepareCommand,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { childProcessStoppingRefusal } from '../constants/child-process-stopping-refusal.constant.js';
import { compileOutputLimitChars } from '../constants/conformance-output-limit.constant.js';
import { toToolEnvironment } from '../constants/tool-environment.constant.js';
import { ConformanceFixtureBuildException } from '../exceptions/conformance-fixture-build.exception.js';
import { ConformancePackageLinkBlockedException } from '../exceptions/conformance-package-link-blocked.exception.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { ConformanceStoppedException } from '../exceptions/conformance-stopped.exception.js';
import type { IBuildOutcome } from '../interfaces/i-build-outcome.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import type { IDriverBuildStaging } from '../interfaces/i-driver-build-staging.js';
import type { IFixturePreparation } from '../interfaces/i-fixture-preparation.js';
import { resolveToolInvocation } from './resolve-tool-invocation.function.js';

/**
 * The folders under a built fixture root that a run recreates. `sdk/` is not among them: the build's
 * output writer owns it, and its ownership check holds only while the SDK sits there alone.
 */
const recreatedDirectoryNames: readonly string[] = ['conformance', 'build', runsDirectoryName];

/** The folder under a built fixture root that the fixture's source is staged in, overlaid. */
const stagedSourceDirectoryName = 'source';

/** The folder under a built fixture root the driver's installed packages are linked into. */
const linkedModulesDirectoryName = 'node_modules';

/** The package name a fixture with none for the target is built with (design §3.0.4 item 1). */
const overlayPackageName = 'acme';

/**
 * Prepares one conformance fixture for a target's driver under one build variant: stages its source
 * with the overlay, builds its SDK, writes the driver and runs its prepare commands (F20, D70, D78,
 * M5 task 402).
 *
 * @remarks
 * - **The overlay** (design §3.0.4 item 1). The fixture is copied to `<fixture root>/source/`, and
 *   the copy's config gains `targets.<target>.package_name: acme` when it names none, and the build
 *   variant's target options at `targets.<target>.options.<key>`. A config the overlay changes is
 *   re-printed by the YAML editor; one it does not change keeps its bytes, so its SDK, down to the
 *   `.stats.yml` config hash, is the one a build of the fixture itself writes.
 * - A driver with a `buildTarget` overlays and builds that config target, not its own key; each of its
 *   `dependencyTargets` is overlaid the same way, under its own driver's SDK folder and the build
 *   variant named like the selected one (D177).
 * - The copy's workspace file names only the target, written to `<fixture root>/<sdk>`, where `<sdk>`
 *   is the driver's `sdkDirectoryName` (`sdk`, or Go's `sdk-go`). The fixture's own `output_path`s
 *   are never read, and the fixture under `fixtures/` is never written.
 * - A build the target's writer refuses is reported, not thrown, when a scenario expects it
 *   (`notWritten`, M5 task 401).
 * - Outside a stainlex source checkout, the environment a driver asks for
 *   (`resolveCachedEnvironment`) is prepared before its prepare commands, online on first use; under
 *   `--offline` a cold cache, or a failed cache probe, is the refusal `ConformanceSeedMissingException`
 *   (exit `2`, M18 task 1355).
 */
export class ConformanceFixtureService {
  /**
   * @param parts - the build, the child-process runner, the toolchain and the compile limit.
   * @param yamlEditService - edits the staged config's keys in place.
   */
  constructor(
    private readonly parts: IConformanceRunnerParts,
    private readonly yamlEditService: YamlEditService = new YamlEditService(),
  ) {}

  /**
   * Stages one fixture's source with the overlay, builds its SDK, recreates its driver's folders,
   * writes the driver and runs its prepare commands.
   *
   * @param preparation - the driver, the build variant, the fixture, its directories and whether a
   *   refusal is expected.
   * @returns `true` when the build was refused as expected: nothing more is written or run.
   * @throws ConformanceFixtureBuildException when the build fails, unless refused as expected, gives
   *   no model, or a prepare command fails.
   * @throws ConformanceStoppedException when a prepare command is refused because stainlex is
   *   stopping.
   * @throws ConformanceSeedMissingException when `--offline` finds the driver's environment or modules
   *   not in the cache.
   */
  async prepareFixture(preparation: IFixturePreparation): Promise<boolean> {
    const { driver, fixture, directories } = preparation;
    const fixtureRoot = join(directories.builtFixturesDirectory, fixture);
    await this.linkInstalledPackages(driver, fixtureRoot);
    const { outcome, model } = await this.parts.buildWithModel({
      startDirectory: await this.stageSource(preparation, fixtureRoot),
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isWorkspaceCheckSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });
    if (preparation.isRefusalExpected && this.isRefused(outcome, driver)) {
      return true;
    }
    if (outcome.isFailing || model === null) {
      throw new ConformanceFixtureBuildException(fixture, this.describeBuildFailure(outcome));
    }
    await this.writeDriver(driver, model, fixtureRoot);
    await this.prepareCachedEnvironment(preparation, fixtureRoot);
    await this.runPrepareCommands(preparation, fixtureRoot);
    return false;
  }

  /**
   * Prepares the environment the driver asks for outside a source checkout, if any.
   *
   * @throws ConformanceSeedMissingException when it is not cached under `--offline`.
   * @throws ConformanceFixtureBuildException when installing or linking it fails.
   */
  private async prepareCachedEnvironment(
    preparation: IFixturePreparation,
    fixtureRoot: string,
  ): Promise<void> {
    const { driver, fixture, isOffline } = preparation;
    const environment = driver.resolveCachedEnvironment?.() ?? null;
    if (environment === null) {
      return;
    }
    try {
      await this.parts.prepareCachedEnvironment({
        environment,
        sdkPath: join(fixtureRoot, driver.sdkDirectoryName),
        fixtureRoot,
        isOffline,
      });
    } catch (error) {
      if (!(error instanceof CheckEnvironmentUnavailableException)) {
        throw error;
      }
      throw isOffline && error.isCacheCold
        ? new ConformanceSeedMissingException(driver.target)
        : new ConformanceFixtureBuildException(fixture, error.message);
    }
  }

  /**
   * Links each of the driver's `installedPackageNames` from stainlex's own installation into
   * `<fixture root>/node_modules/`, so the SDK's compile and the driver's run resolve it however far
   * the fixtures are built from any `node_modules`, such as under the cache directory (release 0.1,
   * D-6, task 1104).
   *
   * @remarks
   * - A link, not `NODE_PATH`: `tsc` never reads `NODE_PATH`, so a WebSocket or webhook SDK would not
   *   compile, and a link serves the compile and the run alike with no change to the driver's isolated
   *   environment (D70 layer 4).
   * - A directory junction on Windows, which needs no elevation; a symbolic link elsewhere.
   * - A link already pointing at the installed package is kept. Any other link at its place, such as one
   *   left by an installation since moved, is removed without recursion, so a link's target is never
   *   followed, and linked again. A real directory there is refused and never deleted.
   * - Two non-isolated runs on one built fixtures directory may race between the removal and the link;
   *   such runs already share and recreate each other's fixture folders, so they are unsupported (D78).
   *
   * @throws CheckCommandUnavailableException when stainlex's installation lacks a package.
   * @throws ConformancePackageLinkBlockedException when a real directory sits where a link goes.
   */
  async linkInstalledPackages(driver: IConformanceDriver, fixtureRoot: string): Promise<void> {
    for (const packageName of driver.installedPackageNames ?? []) {
      const installedPath = await realpath(
        this.parts.resolveInstalledPath(driver.target, packageName),
      );
      const linkPath = join(fixtureRoot, linkedModulesDirectoryName, packageName);
      if ((await this.resolveLinkedPath(linkPath)) === installedPath) {
        continue;
      }
      await this.removeStaleLink(packageName, linkPath);
      await mkdir(dirname(linkPath), { recursive: true });
      await symlink(installedPath, linkPath, 'junction');
    }
  }

  /**
   * Removes whatever link sits where a package's link goes, without following it.
   *
   * @throws ConformancePackageLinkBlockedException when a real directory sits there instead.
   */
  private async removeStaleLink(packageName: string, linkPath: string): Promise<void> {
    const entry = await lstat(linkPath).catch(() => null);
    if (entry?.isDirectory() === true) {
      throw new ConformancePackageLinkBlockedException(packageName, linkPath);
    }
    await rm(linkPath, { force: true });
  }

  /**
   * Says where a link resolves to.
   *
   * @returns its real path, or `null` when nothing is there or the link is dangling.
   */
  private async resolveLinkedPath(linkPath: string): Promise<string | null> {
    try {
      return await realpath(linkPath);
    } catch {
      return null;
    }
  }

  /**
   * Copies the fixture to `<fixture root>/source/`, points the copy's workspace file at the fixture
   * root, and overlays the copy's config.
   *
   * @returns the staged source directory, where the build starts.
   */
  private async stageSource(
    preparation: IFixturePreparation,
    fixtureRoot: string,
  ): Promise<string> {
    const { directories, fixture } = preparation;
    const stagedDrivers: IDriverBuildStaging[] = [
      { driver: preparation.driver, buildVariant: preparation.buildVariant },
      ...preparation.dependencies,
    ];
    const stagedSource = join(fixtureRoot, stagedSourceDirectoryName);
    await rm(stagedSource, { recursive: true, force: true });
    await cp(join(directories.fixturesDirectory, fixture), stagedSource, { recursive: true });
    await this.renameToStainlexNames(stagedSource);
    await this.redirectOutput(stagedSource, fixtureRoot, stagedDrivers);
    const configPath = join(stagedSource, stainlexConfigFileName);
    const config = await readFile(configPath, 'utf8');
    const overlaidConfig = stagedDrivers.reduce(
      (overlaid, staging) => this.overlayConfig(overlaid, staging, fixture),
      config,
    );
    if (overlaidConfig !== config) {
      await writeFile(configPath, overlaidConfig, 'utf8');
    }
    return stagedSource;
  }

  /**
   * Renames the staged copy's Stainless-named config and workspace file to the stainlex names, so
   * discovery reads it without a `Migration/NotMigrated` finding while the source fixtures keep
   * their evidence names (M19 design §2.3). The bytes are unchanged.
   */
  private async renameToStainlexNames(stagedSource: string): Promise<void> {
    const at = (name: string): string => join(stagedSource, name);
    await rename(at(fixtureConfigName), at(stainlexConfigFileName));
    await cp(at(stainlessWorkspaceFileName), at(stainlexWorkspaceFileName));
    await rm(dirname(at(stainlessWorkspaceFileName)), { recursive: true, force: true });
  }

  /**
   * Rewrites the staged workspace file so it names only the staged drivers' config targets, each
   * written to its driver's SDK folder under the fixture root.
   */
  private async redirectOutput(
    stagedSource: string,
    fixtureRoot: string,
    stagedDrivers: readonly IDriverBuildStaging[],
  ): Promise<void> {
    const workspacePath = join(stagedSource, stainlexWorkspaceFileName);
    const workspace: unknown = JSON.parse(await readFile(workspacePath, 'utf8'));
    const workspaceDocument = isJsonValue(workspace) && isJsonObject(workspace) ? workspace : {};
    const stagedTargets = Object.fromEntries(
      stagedDrivers.map(({ driver }) => [
        this.resolveConfigTarget(driver),
        {
          output_path: toPosixPath(
            relative(dirname(workspacePath), join(fixtureRoot, driver.sdkDirectoryName)),
          ),
        },
      ]),
    );
    const stagedWorkspace = {
      ...workspaceDocument,
      stainless_config: `../${stainlexConfigFileName}`,
      targets: stagedTargets,
    };
    await writeFile(workspacePath, `${JSON.stringify(stagedWorkspace, null, 2)}\n`, 'utf8');
  }

  /**
   * The config with one staged driver's overlay: `targets.<config target>.package_name: acme` when
   * it names none, the driver's overlay default when the fixture sets none of the keys it stands in
   * for, then each of the build variant's target options at `targets.<config target>.options.<key>`,
   * in their order.
   */
  private overlayConfig(config: string, staging: IDriverBuildStaging, fixture: string): string {
    const { driver, buildVariant } = staging;
    const { yamlEditService } = this;
    const targetSegments = ['targets', this.resolveConfigTarget(driver)];
    let overlaidConfig = yamlEditService.hasIn(config, [...targetSegments, 'package_name'])
      ? config
      : yamlEditService.setIn(config, [...targetSegments, 'package_name'], overlayPackageName);
    const overlayDefault = driver.fixtureOverlayDefault?.(fixture);
    if (
      overlayDefault !== undefined &&
      !overlayDefault.unlessSet.some((path) =>
        yamlEditService.hasIn(config, [...targetSegments, ...path]),
      )
    ) {
      overlaidConfig = yamlEditService.setIn(
        overlaidConfig,
        [...targetSegments, ...overlayDefault.keyPath],
        overlayDefault.value,
      );
    }
    for (const [option, value] of Object.entries(buildVariant.targetOptions)) {
      overlaidConfig = yamlEditService.setIn(
        overlaidConfig,
        [...targetSegments, 'options', option],
        value,
      );
    }
    return overlaidConfig;
  }

  /**
   * The config target a driver's overlay writes and builds: its `buildTarget`, else its own key.
   */
  private resolveConfigTarget(driver: IConformanceDriver): string {
    return driver.buildTarget ?? driver.target;
  }

  /**
   * Whether the build failed only because the target's writer, or a dependency target's, refused a
   * shape: it has an Error or Fatal, every one is `Unsupported/NotYetWritten` for one of them, and no
   * deliberate failure ended it. Any other fault still throws, so a refusal never masks it.
   */
  private isRefused(outcome: IBuildOutcome, driver: IConformanceDriver): boolean {
    const targets = [this.resolveConfigTarget(driver), ...(driver.dependencyTargets ?? [])];
    const errors = this.listErrors(outcome);
    return (
      outcome.error === null &&
      errors.length > 0 &&
      errors.every(
        ({ code, target }) =>
          code === 'Unsupported/NotYetWritten' && target !== null && targets.includes(target),
      )
    );
  }

  /** The build's Error and Fatal diagnostics, in its order. */
  private listErrors(outcome: IBuildOutcome): IDiagnostic[] {
    return outcome.diagnostics.filter(
      ({ severity }) =>
        severity === DiagnosticSeverity.error || severity === DiagnosticSeverity.fatal,
    );
  }

  /**
   * Removes `conformance/`, `build/` and `runs/` under the fixture root, then writes the driver's
   * files.
   */
  private async writeDriver(
    driver: IConformanceDriver,
    model: ISdkModel,
    fixtureRoot: string,
  ): Promise<void> {
    await Promise.all(
      recreatedDirectoryNames.map((name) =>
        rm(join(fixtureRoot, name), { recursive: true, force: true }),
      ),
    );
    for (const file of driver.files(model)) {
      const path = join(fixtureRoot, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content, 'utf8');
    }
  }

  /**
   * Runs the driver's prepare commands in order, in the fixture root; the first that fails ends the
   * preparation.
   *
   * @throws ToolchainNotFoundException when a command's toolchain is not installed.
   * @throws ConformanceStoppedException when a command is refused because stainlex is stopping.
   * @throws ConformanceFixtureBuildException with the command's output excerpt when it fails.
   * @throws ConformanceSeedMissingException when a cache probe fails.
   */
  private async runPrepareCommands(
    preparation: IFixturePreparation,
    fixtureRoot: string,
  ): Promise<void> {
    const { driver } = preparation;
    const resolveInstalled = (specifier: string): string =>
      this.parts.resolveInstalledPath(driver.target, specifier);
    for (const prepareCommand of driver.prepareCommands(resolveInstalled, preparation.isOffline)) {
      await this.runPrepareCommand(prepareCommand, resolveInstalled, preparation, fixtureRoot);
    }
  }

  /**
   * Runs one prepare command on the executable its toolchain resolves to through `IToolchain`,
   * under the check timeout.
   *
   * @remarks
   * The command inherits stainlex's environment on purpose, as a check command does, with its own
   * `env` over it: the compiler is a toolchain, and only the driver run is isolated (D70 layer 4).
   * A failed cache probe is the refusal `ConformanceSeedMissingException`, not a build failure.
   */
  private async runPrepareCommand(
    prepareCommand: IConformancePrepareCommand,
    resolveInstalled: (specifier: string) => string,
    { driver, fixture }: IFixturePreparation,
    fixtureRoot: string,
  ): Promise<void> {
    const { command, toolchain, args } = prepareCommand;
    // A Node package's bin is resolved from stainlex's own installation; any other toolchain's
    // program takes the arguments alone, as a check command's does.
    const binArgs = toolchain === ToolchainKind.nodePackage ? [resolveInstalled(command)] : [];
    const outcome = await this.parts.runChildProcess({
      ...resolveToolInvocation(this.parts.toolchain, toolchain, [...binArgs, ...args]),
      cwd: fixtureRoot,
      environment: toToolEnvironment(prepareCommand, this.parts.resolveProcessEnvironment()),
      timeoutMs: this.parts.compileTimeoutMs,
      outputLimitChars: compileOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    if (outcome.spawnError === childProcessStoppingRefusal) {
      throw new ConformanceStoppedException(fixture);
    }
    if (outcome.timedOut || outcome.exitCode !== 0) {
      throw prepareCommand.cacheMissPattern?.test(outcome.output) === true
        ? new ConformanceSeedMissingException(driver.target)
        : ConformanceFixtureBuildException.fromCompileOutcome(fixture, outcome);
    }
  }

  /**
   * Why a fixture's build failed: its first Error or Fatal, else the deliberate failure the run
   * ended on, else that it stopped before the SDK model.
   */
  private describeBuildFailure(outcome: IBuildOutcome): string {
    const [firstError] = this.listErrors(outcome);
    if (firstError !== undefined) {
      return `${firstError.code}: ${firstError.message}`;
    }
    return outcome.error?.message ?? 'the build stopped before the SDK model was built';
  }
}
