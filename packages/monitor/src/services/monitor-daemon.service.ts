import { dirname, join } from 'node:path';

import {
  checkTimeLimitMs,
  daemonReportDirectoryName,
  daemonReportsKept,
  daemonRescanIntervalMs,
  reportFileUnwritableCode,
} from '../constants/monitor-defaults.constant.js';
import { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';
import type { IDaemonPassMemory } from '../interfaces/i-daemon-pass-memory.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { IDaemonPassScope } from '../interfaces/i-daemon-pass-scope.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { ILoadedSchedule } from '../interfaces/i-loaded-schedule.js';
import type { IMonitorDaemonRequest } from '../interfaces/i-monitor-daemon-request.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorRunListener } from '../interfaces/i-monitor-run-listener.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { CheckFileLoaderService } from './check-file-loader.service.js';
import type { MonitorRunService } from './monitor-run.service.js';
import { toRunReportName } from './run-report-name.function.js';
import { DaemonHealthService } from './daemon-health.service.js';
import { HeartbeatService } from './heartbeat.service.js';
import { ScheduleService } from './schedule.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/**
 * Runs every scheduled check when it is due, until the signal aborts (`monitor daemon`, F48, design §8.3).
 *
 * @remarks
 * One process, one loop, one run at a time. Each pass reads the check files and the state, works out every check's
 * next fire exactly from its schedule (no CI slack), waits on `ITimer` until the earliest (at most
 * {@link daemonRescanIntervalMs}, so a new or edited check is picked up), then runs the checks whose fire has come as
 * one run. Runs never overlap, because two runs would each fold their results into the state they read and lose the
 * other's. A check is never started twice: the fires that fell while its run was going are skipped, its next run
 * waits for the first fire after that run ended (so its phase never drifts), and reports them as `overlapSkipped`,
 * which its missed runs then leave out. Each completed run saves `<state dir>/reports/<UTC time>.html` and keeps the
 * newest {@link daemonReportsKept}. A failed pass is reported through the listener, redacted; the daemon waits a
 * rescan interval and goes on, never retrying the failed fire. On abort no new run starts and the run in flight is
 * abandoned unless Slack already accepted its message (`MonitorRunService`'s commit point); the promise resolves.
 * Memory stays flat: between passes the daemon keeps at most one entry per check.
 * Every pass pings the `config.yml` heartbeat: a run's ping is in its report, and a pass with nothing due pings
 * before it waits (M17 design 2 §6.3).
 */
export class MonitorDaemonService {
  private readonly schedules = new ScheduleService();

  private readonly redaction = new SecretRedactionService();

  private readonly health = new DaemonHealthService();

  private readonly heartbeats: HeartbeatService;

  /**
   * @param runService - runs the due checks once, sends to Slack and writes the state and the report.
   * @param loader - reads the check files, for their schedules.
   * @param parts - the clock, the timer, the state store, which holds each check's `lastRunAt`, the report store,
   *   which keeps the newest reports, and the requester of a quiet pass's heartbeat ping.
   */
  constructor(
    private readonly runService: MonitorRunService,
    private readonly loader: CheckFileLoaderService,
    private readonly parts: Pick<
      IMonitorModuleParts,
      'clock' | 'timer' | 'stateStore' | 'reportStore' | 'httpRequester'
    >,
  ) {
    this.heartbeats = new HeartbeatService(parts.httpRequester);
  }

  /**
   * Runs the daemon's loop.
   *
   * @param request - the check directory, the state file, the environment and the build source.
   * @param onRun - receives each completed run's report, after its state and report file are written, and each
   *   failed pass.
   * @param signal - ends the daemon (the CLI's first SIGINT or SIGTERM); the run in flight is abandoned.
   * @returns once `signal` has aborted and the run in flight, if any, has ended; a failed pass never ends it.
   * @throws CheckDirectoryMissingException before the first pass, when the check directory is missing: a pass that
   *   fails later, once the directory is gone, is reported and the daemon goes on.
   */
  async run(
    request: IMonitorDaemonRequest,
    onRun: IMonitorRunListener,
    signal: AbortSignal,
  ): Promise<void> {
    // A missing check directory refuses the daemon here, before the loop that would fail on it every pass.
    this.loader.load(request.checkDirectory);
    const scope: IDaemonPassScope = { request, onRun, signal };
    let memory: IDaemonPassMemory = {
      coveredUntilByName: new Map(),
      failedAt: null,
      lastFireByName: new Map(),
      overlapSkippedByName: new Map(),
    };
    while (!signal.aborted) {
      memory = await this.runPassSafely(scope, memory);
    }
  }

  /**
   * One pass; an error is reported through the listener, then the daemon waits a rescan interval.
   *
   * @returns what the next pass needs; after a failure, with `failedAt` set so the failed fire is not retried.
   */
  private async runPassSafely(
    scope: IDaemonPassScope,
    memory: IDaemonPassMemory,
  ): Promise<IDaemonPassMemory> {
    let secretNames: string[] = [];
    try {
      const load = this.loader.load(scope.request.checkDirectory);
      secretNames = load.checks.flatMap((check) => [...check.environmentNames]);
      return await this.runPass(scope, memory, load);
    } catch (error) {
      if (scope.signal.aborted) {
        return memory;
      }
      const failedAt = this.parts.clock.now();
      const reason = error instanceof Error ? error.message : String(error);
      scope.onRun.onPassFailed(
        this.redaction.redact(
          `${failedAt.toISOString()} The daemon's pass failed; it goes on at the next fire: ${reason}`,
          this.redaction.buildRedactionSet(scope.request.environment, secretNames),
        ),
      );
      await this.parts.timer.wait(daemonRescanIntervalMs, scope.signal);
      return { ...memory, failedAt };
    }
  }

  /**
   * Pings the heartbeat and waits for the earliest fire, or runs the checks whose fire has come (the run pings).
   *
   * @returns what the next pass needs.
   */
  private async runPass(
    scope: IDaemonPassScope,
    memory: IDaemonPassMemory,
    load: ICheckFileLoad,
  ): Promise<IDaemonPassMemory> {
    const schedules = this.collectSchedules(load.checks);
    const now = this.parts.clock.now().getTime();
    await this.recordHealth(scope, schedules, 0);
    const nextFires = await this.resolveNextFires(schedules, scope.request.statePath, memory);
    const dueNames = [...nextFires]
      .filter(([, fire]) => fire === null || fire.getTime() <= now)
      .map(([name]) => name);
    if (dueNames.length === 0) {
      await this.pingQuietPass(scope, load);
      await this.parts.timer.wait(this.resolveWaitMs(nextFires, now), scope.signal);
      return memory;
    }
    await this.recordHealth(scope, schedules, dueNames.length);
    const report = await this.runDueChecks(scope, dueNames, memory.overlapSkippedByName);
    if (report === null) {
      return memory;
    }
    scope.onRun.onRun(report);
    return this.rememberRun(memory, report, schedules, nextFires);
  }

  /**
   * Pings the heartbeat on a pass with nothing due, so a quiet hour still pings (M17 design 2 §6.3): `failUrl` when
   * loading raised a `Monitor/*` Error. A failed ping is told to the listener; the daemon goes on.
   */
  private async pingQuietPass(scope: IDaemonPassScope, load: ICheckFileLoad): Promise<void> {
    const heartbeat = await this.heartbeats.pingHeartbeat(
      {
        config: load.settings.heartbeat,
        isImpaired: this.heartbeats.isImpaired(load.diagnostics, []),
        environment: scope.request.environment,
        redactionSet: this.redaction.buildRedactionSet(
          scope.request.environment,
          load.checks.flatMap((check) => [...check.environmentNames]),
        ),
      },
      scope.signal,
    );
    if (heartbeat?.status === HeartbeatStatus.failed) {
      scope.onRun.onHeartbeatFailed(heartbeat);
    }
  }

  /** Each scheduled check's schedule, by check name. */
  private collectSchedules(checks: readonly ILoadedCheck[]): Map<string, ILoadedSchedule> {
    const schedules = new Map<string, ILoadedSchedule>();
    for (const check of checks) {
      if (check.schedule !== null) {
        schedules.set(check.file.name, check.schedule);
      }
    }
    return schedules;
  }

  /**
   * Writes the health file (D-9); a failed write is reported through the listener and the daemon goes on.
   *
   * @param dueCount - how many checks the run about to start has, whose worst case is every batch of
   *   the request's `concurrency` taking the full {@link checkTimeLimitMs}; `0` for a pass that starts none.
   */
  private async recordHealth(
    scope: IDaemonPassScope,
    schedules: ReadonlyMap<string, ILoadedSchedule>,
    dueCount: number,
  ): Promise<void> {
    const now = this.parts.clock.now();
    const runWorstCaseMs = Math.ceil(dueCount / scope.request.concurrency) * checkTimeLimitMs;
    try {
      await this.health.record(scope.request.statePath, {
        writtenAt: now.toISOString(),
        staleAfter: this.health
          .resolveStaleAfter(now, [...schedules.values()], runWorstCaseMs)
          .toISOString(),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      scope.onRun.onPassFailed(
        `${now.toISOString()} The daemon's health file was not written: ${reason}`,
      );
    }
  }

  /**
   * Each scheduled check's next fire, from the fire of its last run here, else from its `lastRunAt` in the state.
   *
   * @returns by check name, the first fire after that one that is later than the check's covered time; `null` for
   *   a check that has never run, or has a change that was never told, and is not covered: it is due now.
   */
  private async resolveNextFires(
    schedules: ReadonlyMap<string, ILoadedSchedule>,
    statePath: string,
    memory: IDaemonPassMemory,
  ): Promise<Map<string, Date | null>> {
    const { state } = await this.parts.stateStore.read(statePath);
    const lastRunByName = this.schedules.indexToldRuns(state);
    const nextFires = new Map<string, Date | null>();
    for (const [name, schedule] of schedules) {
      const coveredUntil = this.resolveCoveredUntil(name, memory);
      const countedFrom = this.resolveCountedFrom(name, lastRunByName.get(name), memory);
      if (countedFrom === null) {
        nextFires.set(name, null);
        continue;
      }
      let fire = this.schedules.nextFireAfter(schedule, countedFrom);
      while (coveredUntil !== null && fire.getTime() <= coveredUntil.getTime()) {
        fire = this.schedules.nextFireAfter(schedule, fire);
      }
      nextFires.set(name, fire);
    }
    return nextFires;
  }

  /**
   * The moment a check's next fires count from: the fire its last run here was for, so a run that started late (a pass
   * takes time) does not push the next ones back.
   *
   * @param lastRunAt - the check's last run in the state; later than its last run here when another process ran it.
   * @returns that fire, else `lastRunAt`, else the check's covered time; `null` when it has none of them.
   */
  private resolveCountedFrom(
    name: string,
    lastRunAt: Date | undefined,
    memory: IDaemonPassMemory,
  ): Date | null {
    const lastFire = memory.lastFireByName.get(name);
    const ranUntil = memory.coveredUntilByName.get(name);
    const isRunElsewhere =
      lastRunAt !== undefined && ranUntil !== undefined && lastRunAt.getTime() > ranUntil.getTime();
    if (lastFire !== undefined && !isRunElsewhere) {
      return lastFire;
    }
    return lastRunAt ?? this.resolveCoveredUntil(name, memory);
  }

  /** The time to the earliest next fire, at most {@link daemonRescanIntervalMs}; every fire given is after `now`. */
  private resolveWaitMs(nextFires: ReadonlyMap<string, Date | null>, now: number): number {
    return Math.min(
      daemonRescanIntervalMs,
      ...[...nextFires.values()].map((fire) => (fire?.getTime() ?? now) - now),
    );
  }

  /** The later of when the check's last completed run ended and when the last failed pass ended; `null` for neither. */
  private resolveCoveredUntil(name: string, memory: IDaemonPassMemory): Date | null {
    const ranUntil = memory.coveredUntilByName.get(name) ?? null;
    if (ranUntil === null || memory.failedAt === null) {
      return ranUntil ?? memory.failedAt;
    }
    return ranUntil.getTime() > memory.failedAt.getTime() ? ranUntil : memory.failedAt;
  }

  /**
   * Runs the named checks once, saving the report under the state file's folder through the report store, then
   * keeping the newest {@link daemonReportsKept} there.
   *
   * @returns the run's report when it completed (its state written), else `null` for an abandoned run.
   */
  private async runDueChecks(
    scope: IDaemonPassScope,
    dueNames: string[],
    overlapSkippedByName: ReadonlyMap<string, number>,
  ): Promise<IMonitorRunReport | null> {
    const { request, signal } = scope;
    const reportDirectory = join(dirname(request.statePath), daemonReportDirectoryName);
    const reportPath = join(reportDirectory, toRunReportName(this.parts.clock.now()));
    const report = await this.runService.run(
      {
        ...request,
        names: dueNames,
        isDueOnly: false,
        reportPath,
        overlapSkippedByName,
        hostTimeLimitMs: null,
      },
      signal,
    );
    if (signal.aborted && !(await this.isStateWritten(report, request.statePath))) {
      return null;
    }
    const isReportWritten = !report.diagnostics.some(
      ({ code }) => code === reportFileUnwritableCode,
    );
    if (isReportWritten) {
      await this.parts.reportStore.prune(reportDirectory, daemonReportsKept);
    }
    return report;
  }

  /**
   * Whether the run wrote its last state: a check of the report has the run's start as its `lastRunAt`, and the state is
   * not one the run wrote while its checks still went.
   */
  private async isStateWritten(report: IMonitorRunReport, statePath: string): Promise<boolean> {
    const names = new Set(report.checks.map(({ name }) => name));
    const { state } = await this.parts.stateStore.read(statePath);
    return (
      state.unfinishedRunId !== report.runId &&
      state.checks.some((entry) => names.has(entry.name) && entry.lastRunAt === report.startedAt)
    );
  }

  /**
   * Folds a completed run into the memory: each of its checks is covered until now, and the fires that fell while it
   * ran become its pending `overlapSkipped`. Checks no longer scheduled are dropped.
   *
   * @param nextFires - the fire each check ran for; `null` for one that had none, whose fires count from the run's start.
   * @returns the memory for the next pass.
   */
  private rememberRun(
    memory: IDaemonPassMemory,
    report: IMonitorRunReport,
    schedules: ReadonlyMap<string, ILoadedSchedule>,
    nextFires: ReadonlyMap<string, Date | null>,
  ): IDaemonPassMemory {
    const startedAt = new Date(report.startedAt);
    const endedAt = this.parts.clock.now();
    const coveredUntilByName = this.keepScheduled(memory.coveredUntilByName, schedules);
    const lastFireByName = this.keepScheduled(memory.lastFireByName, schedules);
    const overlapSkippedByName = this.keepScheduled(memory.overlapSkippedByName, schedules);
    for (const { name } of report.checks) {
      const schedule = schedules.get(name);
      if (schedule !== undefined) {
        const lastFire = nextFires.get(name) ?? startedAt;
        coveredUntilByName.set(name, endedAt);
        lastFireByName.set(name, lastFire);
        overlapSkippedByName.set(name, this.countFires(schedule, lastFire, startedAt, endedAt));
      }
    }
    return { ...memory, coveredUntilByName, lastFireByName, overlapSkippedByName };
  }

  /** A copy of a map by check name with only the checks still scheduled. */
  private keepScheduled<Value>(
    valueByName: ReadonlyMap<string, Value>,
    schedules: ReadonlyMap<string, ILoadedSchedule>,
  ): Map<string, Value> {
    return new Map([...valueByName].filter(([name]) => schedules.has(name)));
  }

  /** How many of the fires counted from `lastFire` fell after `startedAt`, up to and including `endedAt`. */
  private countFires(
    schedule: ILoadedSchedule,
    lastFire: Date,
    startedAt: Date,
    endedAt: Date,
  ): number {
    let fires = 0;
    let fire = this.schedules.nextFireAfter(schedule, lastFire);
    while (fire.getTime() <= endedAt.getTime()) {
      fires += fire.getTime() > startedAt.getTime() ? 1 : 0;
      fire = this.schedules.nextFireAfter(schedule, fire);
    }
    return fires;
  }
}
