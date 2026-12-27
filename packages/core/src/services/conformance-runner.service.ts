import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

import {
  type ILoadedScenario,
  type IScenarioResult,
  ScenarioOutcomeKind,
} from '@stainlex/conformance';
import { type IConformanceBuildVariant, type IConformanceDriver } from '@stainlex/writer-kit';

import { resolveConformanceConcurrency } from '../constants/conformance-concurrency.constant.js';
import { compileOutputLimitChars } from '../constants/conformance-output-limit.constant.js';
import { ConformanceBuildVariantUnknownException } from '../exceptions/conformance-build-variant-unknown.exception.js';
import { ConformanceDriverMissingException } from '../exceptions/conformance-driver-missing.exception.js';
import { ConformanceRuntimeInvalidException } from '../exceptions/conformance-runtime-invalid.exception.js';
import type { IConformanceReport } from '../interfaces/i-conformance-report.js';
import type { IConformanceRequest } from '../interfaces/i-conformance-request.js';
import type { IBuildVariantRun } from '../interfaces/i-build-variant-run.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import type { IExceptionScope } from '../interfaces/i-exception-scope.js';
import type { IFixtureDirectories } from '../interfaces/i-fixture-directories.js';
import type { IPreparedFixtures } from '../interfaces/i-prepared-fixtures.js';
import type { IScenarioVariantRun } from '../interfaces/i-scenario-variant-run.js';
import { ConformanceFixtureService } from './conformance-fixture.service.js';
import { ScenarioSelectionService } from './scenario-selection.service.js';
import { resolveDependencyStagings } from './resolve-dependency-stagings.function.js';
import { resolveRunExecutable } from './resolve-run-executable.function.js';
import { TargetExceptionService } from './target-exception.service.js';

/** The start of an isolated run's own directory name under the built fixtures directory (OD-68(b)). */
const isolatedRunDirectoryPrefix = 'run-';

/** The Windows script extensions that cannot be spawned without a shell, so are refused as a runtime. */
const shimExtensions: ReadonlySet<string> = new Set(['.cmd', '.bat']);

/**
 * Runs the conformance scenarios against one target's driver (F20, D70, D78).
 *
 * @remarks
 * 1. The target's driver is found, or `ConformanceDriverMissingException` is thrown. The executable
 *    its run command's toolchain runs on is resolved through `IToolchain`, before anything is built,
 *    so a missing Python or Go is a `ToolchainNotFoundException` (`Toolchain/NotFound`), never a
 *    spawn's `ENOENT`; so is every prepare command's. A `builtBinary` run command (ON-11) needs no
 *    executable, and each scenario runs the program its fixture's prepare commands built.
 *    A `--runtime` replaces the executable for a `nodePackage` driver only, and is refused for any
 *    other; its file must exist and answer `--version`, or `ConformanceRuntimeInvalidException`
 *    is thrown; the report's `runtime` is its name and version.
 * 2. The scenarios are loaded and filtered by `scenarioPatterns` (MB-14): each pattern is matched
 *    against `<row>/<id>` and `<id>`, `*` matching any run of characters except `/`. A pattern that
 *    matches nothing throws `ScenarioPatternUnmatchedException` before anything is built; this
 *    supersedes the M2a `unknownScenarioIds` list (OD-15).
 * 3. For each of the driver's build variants in turn (M5 task 402), or only the one
 *    `--build-variant` names (task 463, `ConformanceBuildVariantUnknownException` for one it lacks), each fixture the selected
 *    scenarios name is prepared once, serially, in their path order, into
 *    `<built fixtures>/<target>-<buildVariant>/<fixture>/`, unless every selected scenario on it is
 *    `notApplicable` for the target under that variant (M5 task 401): staged with the overlay and
 *    built through the pipeline (`--fail-on error`, test step skipped); its `conformance/`, `build/`
 *    and `runs/` removed; the driver's files written; its prepare commands run in order
 *    ({@link ConformanceFixtureService}).
 *    A failing build, a missing model or a failed prepare command throws
 *    `ConformanceFixtureBuildException`,
 *    except a build the writer refuses (`Unsupported/NotYetWritten`) on a fixture whose scenarios
 *    expect it (`notWritten`), whose scenarios are then reported `notWritten`;
 *    a prepare command refused because stainlex is stopping throws `ConformanceStoppedException`.
 *    An isolated run (`--isolated`, OD-68(b)) builds in a fresh `run-<suffix>/` under the built
 *    fixtures directory, which is removed when the run ends, passing or not; any other run builds in
 *    the shared built fixtures directory and leaves the SDKs there (D78).
 * 4. Each scenario runs once per run variant of the driver, each on a fresh scripted-server session,
 *    on the executable of step 1, at most `resolveConformanceConcurrency(cpuCount)` at once; a
 *    `notApplicable` scenario, or one on a refused fixture, is not run. When the driver has more than
 *    one build or run variant, each result's id gains the suffix `@<buildVariant>/<runVariant>`. A `notWritten`
 *    scenario that runs and does not fail is failed with `Conformance/ExceptionNowPasses`
 *    ({@link TargetExceptionService}).
 * 5. The results come back by build variant, then in the scenarios' path order, which the loader
 *    sorts by, each scenario's run variants in the driver's order.
 * 6. An unfiltered run (`scenarioPatterns: null`) audits the rows: every row of
 *    `auditedContractRows` with no `pass` or `divergence` scenario is in `uncoveredRows`, and fails
 *    the run, unless every scenario of it is excepted, when it is in `exceptedRows` instead. A run
 *    that covers no row excuses none.
 */
export class ConformanceRunnerService {
  /**
   * @param parts - the build, the scenario loader and runner, the child-process runner, the
   *   drivers, the directories and the limits.
   * @param scenarioSelectionService - filters the scenarios by pattern and audits the rows.
   * @param conformanceFixtureService - builds each fixture and writes and prepares its driver.
   * @param targetExceptionService - applies the scenarios' `targetExceptions` to the run.
   */
  constructor(
    private readonly parts: IConformanceRunnerParts,
    private readonly scenarioSelectionService: ScenarioSelectionService = new ScenarioSelectionService(),
    private readonly conformanceFixtureService: ConformanceFixtureService = new ConformanceFixtureService(
      parts,
    ),
    private readonly targetExceptionService: TargetExceptionService = new TargetExceptionService(),
  ) {}

  /**
   * Runs the requested scenarios against the requested target.
   *
   * @param request - the target, the scenario patterns or `null` for all, and the runtime or `null`.
   * @returns one result per scenario, the uncovered and the excepted rows of an unfiltered run, and
   *   whether any result failed or any row is uncovered.
   * @throws ConformanceDriverMissingException when the target has no driver (exit `2`).
   * @throws ConformanceBuildVariantUnknownException when the driver has no such build variant (exit `2`).
   * @throws ConformanceDriverMissingException when a dependency target of the driver has no driver (exit `2`).
   * @throws ToolchainNotFoundException when the driver's toolchain is not installed (exit `1`).
   * @throws ConformanceRuntimeInvalidException when `--runtime` is missing, has no version, or is
   *   given for a driver that does not run on Node (exit `2`).
   * @throws ScenarioPatternUnmatchedException when a pattern matches no scenario (exit `2`).
   * @throws ConformanceFixtureBuildException when a fixture or its driver does not build (exit `1`).
   * @throws ConformanceStoppedException when stainlex is stopped while a fixture is prepared.
   * @throws ScenarioInvalidException when a scenario file breaks a rule.
   */
  async run(request: IConformanceRequest): Promise<IConformanceReport> {
    const { target, scenarioPatterns } = request;
    const driver = this.requireDriver(target);
    const buildVariants = this.selectBuildVariants(driver, request.buildVariant);
    // Resolved once: a relative command is looked up against the child's cwd, not stainlex's.
    const runtimePath = request.runtime === null ? null : resolve(request.runtime);
    const executable = resolveRunExecutable(
      this.parts,
      driver,
      runtimePath,
      request.isOffline === true,
    );
    const variantRuns = buildVariants.map((buildVariant) => ({
      driver,
      buildVariant,
      dependencies: resolveDependencyStagings(this.parts.drivers, driver, buildVariant),
      executable,
      isOffline: request.isOffline === true,
    }));
    const runtime = runtimePath === null ? null : await this.describeRuntime(runtimePath);
    const scenarios = await this.parts.loadScenarios();
    const selectedScenarios =
      scenarioPatterns === null
        ? scenarios
        : this.scenarioSelectionService.selectScenarios(scenarios, scenarioPatterns);
    const results = request.isIsolated
      ? await this.runIsolated(variantRuns, selectedScenarios)
      : await this.runBuildVariants(variantRuns, selectedScenarios, this.parts);
    const isAudited = scenarioPatterns === null;
    const uncoveredRows = isAudited ? this.scenarioSelectionService.listUncoveredRows(results) : [];
    const exceptedRows = isAudited ? this.scenarioSelectionService.listExceptedRows(results) : [];
    const isFailing =
      results.some(({ outcome }) => outcome === ScenarioOutcomeKind.fail) ||
      uncoveredRows.length > 0;
    return { target, runtime, results, uncoveredRows, exceptedRows, isFailing };
  }

  /**
   * Prepares and runs the scenarios once per selected build variant, in the driver's order.
   *
   * @param variantRuns - the driver, the executable and each selected build variant
   *   (`selectBuildVariants`).
   * @param selectedScenarios - the scenarios to run, in path order.
   * @param directories - where the fixtures are read from and built into.
   * @returns the results, by build variant, each in the scenarios' order.
   */
  private async runBuildVariants(
    variantRuns: readonly IBuildVariantRun[],
    selectedScenarios: readonly ILoadedScenario[],
    directories: IFixtureDirectories,
  ): Promise<IScenarioResult[]> {
    const results: IScenarioResult[] = [];
    for (const variantRun of variantRuns) {
      results.push(...(await this.prepareAndRun(variantRun, selectedScenarios, directories)));
    }
    return results;
  }

  /**
   * Prepares each fixture the scenarios name under one build variant, once and serially, into the
   * variant's own directory, then runs the scenarios against them. A fixture whose every scenario is
   * `notApplicable` under the variant is not prepared.
   *
   * @param variantRun - the driver, the build variant and the executable.
   * @param selectedScenarios - the scenarios to run, in path order.
   * @param directories - where the fixtures are read from and built into.
   * @returns the results in the scenarios' order.
   */
  private async prepareAndRun(
    variantRun: IBuildVariantRun,
    selectedScenarios: readonly ILoadedScenario[],
    directories: IFixtureDirectories,
  ): Promise<IScenarioResult[]> {
    const { driver, buildVariant } = variantRun;
    const { target } = driver;
    const { targetExceptionService } = this;
    const variantDirectories: IFixtureDirectories = {
      fixturesDirectory: directories.fixturesDirectory,
      builtFixturesDirectory: join(
        directories.builtFixturesDirectory,
        `${target}-${buildVariant.name}`,
      ),
    };
    const refusedFixtures = new Set<string>();
    for (const fixture of this.listFixtures(selectedScenarios)) {
      const scenariosOnFixture = selectedScenarios.filter(
        (loaded) => loaded.scenario.fixture === fixture,
      );
      if (
        targetExceptionService.isFixtureSkipped(
          scenariosOnFixture,
          target,
          buildVariant.name,
          driver.runVariants,
        )
      ) {
        continue;
      }
      const isRefused = await this.conformanceFixtureService.prepareFixture({
        driver,
        buildVariant,
        dependencies: variantRun.dependencies,
        fixture,
        isOffline: variantRun.isOffline,
        directories: variantDirectories,
        isRefusalExpected: targetExceptionService.isRefusalExpected(
          scenariosOnFixture,
          [target, ...(driver.dependencyTargets ?? [])],
          buildVariant.name,
        ),
      });
      if (isRefused) {
        refusedFixtures.add(fixture);
      }
    }
    const { builtFixturesDirectory } = variantDirectories;
    return this.runScenarios(variantRun, selectedScenarios, {
      builtFixturesDirectory,
      refusedFixtures,
    });
  }

  /**
   * Builds and runs the scenarios in a fresh run directory under the built fixtures directory, and
   * removes that directory when the run ends, however it ends (OD-68(b)).
   *
   * @param variantRuns - the driver, the executable and each selected build variant.
   * @param selectedScenarios - the scenarios to run, in path order.
   * @returns the results in the scenarios' order.
   * @remarks
   * The directory is under the built fixtures directory, never the system temp directory, so the
   * built SDKs stay inside the workspace and resolve the fixtures' dependencies offline (D78). Its
   * name is random, which no output sees: it is never written into an SDK or a driver.
   */
  private async runIsolated(
    variantRuns: readonly IBuildVariantRun[],
    selectedScenarios: readonly ILoadedScenario[],
  ): Promise<IScenarioResult[]> {
    const { fixturesDirectory, builtFixturesDirectory } = this.parts;
    await mkdir(builtFixturesDirectory, { recursive: true });
    const runDirectory = await mkdtemp(join(builtFixturesDirectory, isolatedRunDirectoryPrefix));
    const directories: IFixtureDirectories = {
      fixturesDirectory,
      builtFixturesDirectory: runDirectory,
    };
    try {
      return await this.runBuildVariants(variantRuns, selectedScenarios, directories);
    } finally {
      // Retried: on Windows an indexer or antivirus can briefly hold a file (EBUSY/EPERM), and a throw
      // here would replace the run's own result.
      await rm(runDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }

  /**
   * The fixtures the scenarios name, each once, in the scenarios' order.
   */
  private listFixtures(selectedScenarios: readonly ILoadedScenario[]): string[] {
    return [...new Set(selectedScenarios.map((loaded) => loaded.scenario.fixture))];
  }

  /**
   * The runtime's name and version, from its `--version` (M2b task 84).
   *
   * @param executable - the absolute path `--runtime` resolved to.
   * @returns `<file stem> <--version output>`, such as `bun 1.2.19`; the name is the file's name
   *   without its extension, so `node22.exe` gives `node22`.
   * @throws ConformanceRuntimeInvalidException when the file is a `.cmd` or `.bat` shim, is missing,
   *   does not start, or prints no version.
   */
  private async describeRuntime(executable: string): Promise<string> {
    if (shimExtensions.has(extname(executable).toLowerCase())) {
      throw new ConformanceRuntimeInvalidException(
        executable,
        'a .cmd or .bat shim cannot be run without a shell; give the real executable',
      );
    }
    if (!existsSync(executable)) {
      throw new ConformanceRuntimeInvalidException(executable, 'no such file');
    }
    const outcome = await this.parts.runChildProcess({
      command: executable,
      args: ['--version'],
      cwd: dirname(executable),
      environment: {},
      timeoutMs: this.parts.compileTimeoutMs,
      outputLimitChars: compileOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    const version = outcome.stdout.trim();
    if (outcome.spawnError !== null || outcome.exitCode !== 0 || version === '') {
      throw new ConformanceRuntimeInvalidException(
        executable,
        outcome.spawnError ?? `--version gave exit code ${outcome.exitCode} and '${version}'`,
      );
    }
    return `${basename(executable, extname(executable))} ${version}`;
  }

  /**
   * The build variants to run (M5 task 463): the one `--build-variant` names, or all of the driver's,
   * in its order, when none is named. Result ids still name the variant whenever the driver has more
   * than one (`listScenarioRuns`), so a selected run's ids match a full run's.
   *
   * @param driver - the target's driver.
   * @param buildVariant - the build variant named, or `null` for all.
   * @returns the build variants.
   * @throws ConformanceBuildVariantUnknownException when the driver has no such build variant.
   */
  private selectBuildVariants(
    driver: IConformanceDriver,
    buildVariant: string | null,
  ): readonly IConformanceBuildVariant[] {
    if (buildVariant === null) {
      return driver.buildVariants;
    }
    const selected = driver.buildVariants.filter(({ name }) => name === buildVariant);
    if (selected.length === 0) {
      throw new ConformanceBuildVariantUnknownException(
        driver.target,
        buildVariant,
        driver.buildVariants.map(({ name }) => name),
      );
    }
    return selected;
  }

  /**
   * The target's driver.
   *
   * @throws ConformanceDriverMissingException when no driver answers to the target.
   */
  private requireDriver(target: string): IConformanceDriver {
    const { drivers } = this.parts;
    const driver = drivers.find((candidate) => candidate.target === target);
    if (driver === undefined) {
      throw new ConformanceDriverMissingException(
        target,
        drivers.map((candidate) => candidate.target),
      );
    }
    return driver;
  }

  /**
   * Runs each scenario once per run variant, at most `resolveConformanceConcurrency(cpuCount)` at
   * once, each against its fixture built under the build variant; an excepted scenario that is not
   * run gets its result without a worker's run.
   *
   * @param variantRun - the driver, the build variant and the executable.
   * @param selectedScenarios - the scenarios to run, in path order.
   * @param preparedFixtures - where the scenarios' fixtures were built, and which were refused.
   * @returns the results in the scenarios' order, each scenario's run variants in the driver's order.
   */
  private async runScenarios(
    variantRun: IBuildVariantRun,
    selectedScenarios: readonly ILoadedScenario[],
    preparedFixtures: IPreparedFixtures,
  ): Promise<IScenarioResult[]> {
    const { target } = variantRun.driver;
    const buildVariant = variantRun.buildVariant.name;
    const scenarioRuns = this.listScenarioRuns(variantRun, selectedScenarios);
    const results: IScenarioResult[] = [];
    const queue = scenarioRuns.entries();
    const runFromQueue = async (): Promise<void> => {
      for (const [index, scenarioRun] of queue) {
        const { loaded } = scenarioRun;
        const scope: IExceptionScope = { target, buildVariant, runVariant: scenarioRun.runVariant };
        const exceptedResult = this.targetExceptionService.toExceptedResult(
          loaded,
          scope,
          preparedFixtures.refusedFixtures.has(loaded.scenario.fixture),
        );
        results[index] =
          exceptedResult ??
          this.targetExceptionService.failStaleException(
            await this.runScenarioOnFixture(
              variantRun,
              scenarioRun,
              preparedFixtures.builtFixturesDirectory,
            ),
            loaded,
            scope,
          );
      }
    };
    const workerCount = Math.min(
      resolveConformanceConcurrency(this.parts.cpuCount),
      scenarioRuns.length,
    );
    await Promise.all(Array.from({ length: workerCount }, runFromQueue));
    return results;
  }

  /**
   * Each scenario once per run variant of the driver, its id suffixed with
   * `@<buildVariant>/<runVariant>` when the driver has more than one build or run variant, so each
   * replay has its own result and its own `runs/` folder.
   */
  private listScenarioRuns(
    variantRun: IBuildVariantRun,
    selectedScenarios: readonly ILoadedScenario[],
  ): IScenarioVariantRun[] {
    const { driver, buildVariant } = variantRun;
    const isVariantNamed = driver.buildVariants.length > 1 || driver.runVariants.length > 1;
    return selectedScenarios.flatMap((loaded) =>
      driver.runVariants.map((runVariant) => ({
        loaded: isVariantNamed
          ? { ...loaded, id: `${loaded.id}@${buildVariant.name}/${runVariant}` }
          : loaded,
        runVariant,
      })),
    );
  }

  /**
   * Runs one scenario under one run variant against its built fixture.
   *
   * @param variantRun - the driver, the build variant and the executable, `null` for a built binary.
   * @param scenarioRun - the scenario and its run variant.
   * @param builtFixturesDirectory - where the build variant's fixtures were built.
   * @returns what the scenario run returned.
   */
  private runScenarioOnFixture(
    variantRun: IBuildVariantRun,
    scenarioRun: IScenarioVariantRun,
    builtFixturesDirectory: string,
  ): Promise<IScenarioResult> {
    const { driver, executable } = variantRun;
    const { loaded, runVariant } = scenarioRun;
    const fixtureDirectory = join(builtFixturesDirectory, loaded.scenario.fixture);
    const runCommand = driver.runCommand(fixtureDirectory, runVariant);
    // A built binary is its own executable: the program its fixture's prepare commands wrote (ON-11).
    return this.parts.runScenario(loaded, {
      target: driver.target,
      ...(driver.dependencyTargets === undefined
        ? {}
        : { dependencyTargets: driver.dependencyTargets }),
      fixtureDirectory,
      executable: executable ?? runCommand.command,
      runCommand,
    });
  }
}
