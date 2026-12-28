import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { editionRegistry, type IJsonObject, isJsonObject, type JsonValue } from '@stainlex/config';
import type { Ajv, ValidateFunction } from 'ajv';

import { createByteCycle } from '../constants/byte-cycle.constant.js';
import {
  filesDirectoryName,
  fixtureHostSuffix,
  runsDirectoryName,
  scenarioTimeoutMs,
} from '../constants/conformance-run.constant.js';
import { responseSettleTimeoutMs, stallRerunLimit } from '../constants/gap-tolerance.constant.js';
import { ScenarioOutcomeKind } from '../enums/scenario-outcome-kind.enum.js';
import type { IDivergence } from '../interfaces/i-divergence.js';
import type {
  IDriverFileArgument,
  IDriverFileArgumentValue,
} from '../interfaces/i-driver-file-argument.js';
import type { IDriverReport } from '../interfaces/i-driver-report.js';
import type { IDriverRunOutcome } from '../interfaces/i-driver-run-outcome.js';
import type { IDriverRunRequest } from '../interfaces/i-driver-run-request.js';
import type { IFileArgument } from '../interfaces/i-file-argument.js';
import type { IFileArgumentValue } from '../interfaces/i-file-argument-value.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';
import type { IScenarioAttempt } from '../interfaces/i-scenario-attempt.js';
import type { IScenarioAttemptInput } from '../interfaces/i-scenario-attempt-input.js';
import type { IScenarioCall } from '../interfaces/i-scenario-call.js';
import type { IScenarioExpectation } from '../interfaces/i-scenario-expectation.js';
import type { IScenarioResult } from '../interfaces/i-scenario-result.js';
import type { IScenarioRunContext } from '../interfaces/i-scenario-run-context.js';
import type { IScriptedServerHandle } from '../interfaces/i-scripted-server-handle.js';
import type { IDriverRunner } from '../ports/driver-runner.port.js';
import type { IScriptedServer } from '../ports/scripted-server.port.js';
import { driverReportSchema } from '../schemas/driver-report.schema.js';
import type { RequestLogComparisonService } from './request-log-comparison.service.js';

/**
 * Runs one conformance scenario against one target's driver and decides whether it passed (F20, D70).
 *
 * @remarks
 * In order:
 * 1. A divergence is selected (M5 task 401, ruling ON-53): the first whose `target` is the run's and
 *    whose `editions` list the edition the fixture builds under for that target: the one it writes
 *    at `targets.<target>.edition`, else that target's oldest registered edition, as F3 resolves a
 *    missing edition. A target with no registered edition and none written selects no divergence.
 *    A target that wraps another's SDK, as the CLI wraps Go's, takes that target's divergence when it has
 *    none of its own (M10 task 819): it sends what that SDK sends.
 *    Its `routes`, `timeoutMs` and `expect` replace the scenario's routes, `scenarioTimeoutMs` and
 *    expectation, each only when it gives one (`expect` always does).
 * 2. Each file argument (`{ $file: … }` in a call's `args`) is written, as the byte cycle of its
 *    `size`, to `<fixture>/runs/<row>--<id>/files/<name>`.
 * 3. The scripted server starts with the scenario's routes.
 * 4. The driver runs once, with the run key `<row>--<id>`. The client options and calls pass through
 *    unmapped, by neutral name (D77), except that each file argument becomes
 *    `{ $file: { path, name, type, source } }`; the environment is exactly `client.env`.
 * 5. The server stops in a `finally`, so a runner that throws never leaks a listening port. The throw
 *    propagates: it means the runner itself failed, which is a harness fault, not a scenario failure.
 * 6. A driver that timed out, exited non-zero, wrote no report or wrote one that fails
 *    `driverReportSchema` fails the scenario with one failure quoting its output excerpt; the request
 *    log is not compared, because there is no trustworthy report to compare it with.
 * 7. Otherwise, the failures are the {@link RequestLogComparisonService}'s. When a gap among them
 *    is stall-inconclusive (an event-loop stall may explain it), steps 3 to 7 run again, up to
 *    `stallRerunLimit` times, and the last attempt is the result, with `rerunCount` set. A pass is
 *    only ever an attempt measured inside the exact band.
 * 8. The outcome is `fail` when there is a failure, else `divergence` under a selected divergence,
 *    else `pass`. The target's `targetExceptions` are the conformance runner's, not this service's.
 */
export class ScenarioRunService {
  private readonly isDriverReport: ValidateFunction<IDriverReport>;

  /**
   * @param scriptedServer - starts the server each scenario's calls run against.
   * @param driverRunner - runs the target's driver.
   * @param requestLogComparisonService - compares the server's log and the report with the
   *   expectation.
   * @param ajv - the package's Ajv instance; the report schema is compiled once, here.
   */
  constructor(
    private readonly scriptedServer: IScriptedServer,
    private readonly driverRunner: IDriverRunner,
    private readonly requestLogComparisonService: RequestLogComparisonService,
    ajv: Ajv,
  ) {
    this.isDriverReport = ajv.compile<IDriverReport>(driverReportSchema);
  }

  /**
   * Runs one scenario.
   *
   * @param loaded - the scenario, as the loader returned it.
   * @param context - the target, its built fixture and its driver's run command.
   * @returns the outcome (`pass`, `fail` or `divergence`), and one sentence per failure.
   */
  async run(loaded: ILoadedScenario, context: IScenarioRunContext): Promise<IScenarioResult> {
    const divergence = this.selectDivergence(loaded, [
      context.target,
      ...(context.dependencyTargets ?? []),
    ]);
    const { scenario } = loaded;
    const attemptInput = await this.toAttemptInput(loaded, context, divergence);
    let attempt = await this.runAttempt(loaded, context, attemptInput);
    let rerunCount = 0;
    while (attempt.isStallInconclusive && rerunCount < stallRerunLimit) {
      rerunCount += 1;
      attempt = await this.runAttempt(loaded, context, attemptInput);
    }
    const { id, row } = loaded;
    return {
      id,
      fixture: scenario.fixture,
      row,
      outcome: this.toOutcome(attempt.failures, divergence),
      failures: attempt.failures,
      ...(rerunCount === 0 ? {} : { rerunCount }),
    };
  }

  /**
   * What every attempt runs: the divergence's routes, time limit and expectation where it gives them,
   * else the scenario's, and the calls with each file argument written once.
   *
   * @param loaded - the scenario.
   * @param context - the run context, whose fixture directory the files go under.
   * @param divergence - the selected divergence, or `undefined`.
   * @returns the attempt input.
   */
  private async toAttemptInput(
    loaded: ILoadedScenario,
    context: IScenarioRunContext,
    divergence: IDivergence | undefined,
  ): Promise<IScenarioAttemptInput> {
    const { scenario } = loaded;
    const filesDirectory = join(
      context.fixtureDirectory,
      runsDirectoryName,
      this.toRunKey(loaded),
      filesDirectoryName,
    );
    return {
      routes: divergence?.routes ?? scenario.routes,
      calls: await this.writeFileArguments(scenario.calls, filesDirectory),
      timeoutMs: divergence?.timeoutMs ?? scenarioTimeoutMs,
      expectation: divergence?.expect ?? scenario.expect,
    };
  }

  /**
   * Runs one attempt: starts the scripted server, runs the driver once, compares the settled log,
   * and stops the server in a `finally`.
   *
   * @param loaded - the scenario.
   * @param context - the target, its built fixture and its driver's run command.
   * @param attemptInput - the routes, calls, time limit and expectation, the same on every attempt.
   * @returns the attempt's failures, and whether an event-loop stall may explain a gap among them.
   */
  private async runAttempt(
    loaded: ILoadedScenario,
    context: IScenarioRunContext,
    attemptInput: IScenarioAttemptInput,
  ): Promise<IScenarioAttempt> {
    const { routes, calls, timeoutMs, expectation } = attemptInput;
    const handle = await this.scriptedServer.start(routes);
    try {
      const runRequest = { ...this.toRunRequest(loaded, context, handle, calls), timeoutMs };
      const outcome = await this.driverRunner.run(runRequest);
      const report = this.readReport(outcome, timeoutMs);
      return await this.compareSettledLog(handle, expectation, report);
    } finally {
      await handle.stop();
    }
  }

  /** `fail` when there is a failure, else `divergence` when one was selected, else `pass`. */
  private toOutcome(
    failures: readonly string[],
    divergence: IDivergence | undefined,
  ): ScenarioOutcomeKind {
    if (failures.length > 0) {
      return ScenarioOutcomeKind.fail;
    }
    return divergence === undefined ? ScenarioOutcomeKind.pass : ScenarioOutcomeKind.divergence;
  }

  /**
   * Waits for the server's chunked responses and WebSockets to log their end, then compares the log.
   *
   * @remarks
   * The wait comes first so a response closing a moment after the driver exited is never read as
   * `null` (D68 band). A response still open at the band is a failure of its own, never a pass.
   *
   * @param handle - the running server.
   * @param expectation - what the scenario expects.
   * @param report - the validated driver report, or the one failure that says why there is none.
   * @returns one sentence per failure, and whether an event-loop stall may explain a gap among them.
   */
  private async compareSettledLog(
    handle: IScriptedServerHandle,
    expectation: IScenarioExpectation,
    report: IDriverReport | string,
  ): Promise<IScenarioAttempt> {
    const isSettled = await handle.settle(responseSettleTimeoutMs);
    if (typeof report === 'string') {
      return { failures: [report], isStallInconclusive: false };
    }
    const recorded = handle.listRecordedRequests();
    const failures = this.requestLogComparisonService.compare(expectation, recorded, report);
    if (!isSettled) {
      failures.push(
        `a response did not settle within ${responseSettleTimeoutMs} ms of the driver exiting`,
      );
    }
    const isStallInconclusive = this.requestLogComparisonService.isStallInconclusive(
      expectation,
      recorded,
    );
    return { failures, isStallInconclusive };
  }

  /**
   * The divergence that applies to the run (F20 policy rule 2, M5 task 401), or `undefined`.
   *
   * @param loaded - the scenario, with the target editions its fixture writes.
   * @param targets - the target being run, then the targets whose SDKs it wraps.
   * @returns the divergence of the first target that has one.
   */
  private selectDivergence(
    loaded: ILoadedScenario,
    targets: readonly string[],
  ): IDivergence | undefined {
    return targets
      .map((target) => this.findDivergence(loaded, target))
      .find((divergence) => divergence !== undefined);
  }

  /**
   * One target's divergence, or `undefined`.
   *
   * @param loaded - the scenario, with the target editions its fixture writes.
   * @param target - the target.
   * @returns the first divergence naming the target whose `editions` list the edition the fixture
   *   builds under: the one it writes for the target, else the target's oldest registered edition
   *   (the registry lists each scope oldest first); `undefined` when there is neither.
   */
  private findDivergence(loaded: ILoadedScenario, target: string): IDivergence | undefined {
    const buildEdition =
      loaded.fixtureEditions.find((fixtureEdition) => fixtureEdition.target === target)?.edition ??
      editionRegistry.find(({ scope }) => scope === target)?.edition;
    if (buildEdition === undefined) {
      return undefined;
    }
    return loaded.scenario.divergences.find(
      ({ target: divergenceTarget, editions }) =>
        divergenceTarget === target && editions.includes(buildEdition),
    );
  }

  /** The scenario's run key, `<row>--<id>`, unique within a run. */
  private toRunKey(loaded: ILoadedScenario): string {
    return `${loaded.row}--${loaded.id}`;
  }

  /**
   * Writes every file argument of the calls and rewrites it for the driver (MB-17).
   *
   * @remarks
   * Nothing is written, and the calls are returned as they are, when no call has a file argument. The
   * loaded scenario is never changed: a call with a file argument is copied.
   *
   * @param calls - the scenario's calls.
   * @param filesDirectory - `<fixture>/runs/<key>/files`, as an operating-system path.
   * @returns the calls the driver reads, with each `{ $file: IFileArgument }` replaced by
   *   `{ $file: { path, name, type, source } }`.
   */
  private async writeFileArguments(
    calls: readonly IScenarioCall[],
    filesDirectory: string,
  ): Promise<IScenarioCall[]> {
    const fileArguments = calls.flatMap((call) =>
      Object.values(call.args ?? {}).flatMap((value) =>
        this.isFileArgumentValue(value) ? [value.$file] : [],
      ),
    );
    if (fileArguments.length === 0) {
      return [...calls];
    }
    await mkdir(filesDirectory, { recursive: true });
    await Promise.all(
      fileArguments.map((file) =>
        writeFile(join(filesDirectory, file.name), createByteCycle(file.size)),
      ),
    );
    return calls.map((call) =>
      call.args === undefined
        ? call
        : { ...call, args: this.toDriverArguments(call.args, filesDirectory) },
    );
  }

  /**
   * Narrows an `args` value to a file argument.
   *
   * @remarks
   * The scenario schema has already checked that an object with a `$file` key is exactly a file
   * argument, so the key alone decides.
   */
  private isFileArgumentValue(value: JsonValue): value is IJsonObject & IFileArgumentValue {
    return isJsonObject(value) && value.$file !== undefined;
  }

  /** A call's arguments with each file argument replaced by what the driver reads. */
  private toDriverArguments(
    args: Record<string, JsonValue>,
    filesDirectory: string,
  ): Record<string, JsonValue> {
    return Object.fromEntries(
      Object.entries(args).map(([name, value]) => [
        name,
        this.isFileArgumentValue(value)
          ? this.toJsonValue(this.toDriverFileArgument(value.$file, filesDirectory))
          : value,
      ]),
    );
  }

  /** `{ $file: { path, name, type, source } }`, with `type` only when the scenario gives one. */
  private toDriverFileArgument(
    file: IFileArgument,
    filesDirectory: string,
  ): IDriverFileArgumentValue {
    const driverFile: IDriverFileArgument = {
      path: join(filesDirectory, file.name),
      name: file.name,
      source: file.source,
    };
    if (file.type !== undefined) {
      driverFile.type = file.type;
    }
    return { $file: driverFile };
  }

  /**
   * The driver's file argument as the JSON the input file carries.
   *
   * @remarks
   * An interface has no index signature, so it is not a `JsonValue`; the spread copies are object
   * literal types, which are, because every field is a string.
   */
  private toJsonValue(value: IDriverFileArgumentValue): JsonValue {
    return { $file: { ...value.$file } };
  }

  /** The driver run for one scenario, but its time limit: its input, and its exact environment. */
  private toRunRequest(
    loaded: ILoadedScenario,
    context: IScenarioRunContext,
    handle: IScriptedServerHandle,
    calls: IScenarioCall[],
  ): Omit<IDriverRunRequest, 'timeoutMs'> {
    const { client } = loaded.scenario;
    return {
      directory: context.fixtureDirectory,
      runKey: this.toRunKey(loaded),
      command: context.runCommand,
      executable: context.executable,
      input: {
        serverOrigin: handle.origin,
        fixtureHostSuffix,
        clientOptions: client.options ?? {},
        calls,
        ...(client.captureLogs === undefined ? {} : { captureLogs: client.captureLogs }),
        ...(client.browserLike === undefined ? {} : { browserLike: client.browserLike }),
        ...(client.mcpServerOptions === undefined
          ? {}
          : { mcpServerOptions: client.mcpServerOptions }),
      },
      environment: client.env ?? {},
    };
  }

  /**
   * The validated report, or the one failure that says why there is none, quoting the excerpt.
   *
   * @remarks
   * The time limit is checked first: a killed driver also has no exit code and usually no report. A
   * `null` exit code otherwise means a signal killed the driver or it never started.
   *
   * @param outcome - how the driver run ended.
   * @param timeoutMs - the time limit it ran under, which a timed-out failure names.
   */
  private readReport(outcome: IDriverRunOutcome, timeoutMs: number): IDriverReport | string {
    const { reportText, exitCode } = outcome;
    let reason: string;
    if (outcome.isTimedOut) {
      reason = `driver timed out after ${timeoutMs} ms`;
    } else if (exitCode === null) {
      reason = 'driver did not exit normally';
    } else if (exitCode !== 0) {
      reason = `driver exited with code ${exitCode}`;
    } else if (reportText === null) {
      reason = 'driver wrote no report';
    } else {
      const report = this.parseReport(reportText);
      if (typeof report !== 'string') {
        return report;
      }
      reason = `invalid driver report: ${report}`;
    }
    return `${reason}; driver output: ${outcome.outputExcerpt}`;
  }

  /** The report text, parsed and checked against `driverReportSchema`, or what is wrong with it. */
  private parseReport(reportText: string): IDriverReport | string {
    let parsed: unknown;
    try {
      parsed = JSON.parse(reportText);
    } catch {
      return 'not JSON';
    }
    if (this.isDriverReport(parsed)) {
      return parsed;
    }
    const [firstError] = this.isDriverReport.errors ?? [];
    if (firstError === undefined) {
      return '/ is not a driver report';
    }
    const path = firstError.instancePath === '' ? '/' : firstError.instancePath;
    return `${path} ${firstError.message ?? 'is not valid'}`;
  }
}
