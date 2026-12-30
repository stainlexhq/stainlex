import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { defaultRunLabel } from '../constants/monitor-defaults.constant.js';
import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckUnknownException } from '../exceptions/monitor-check-unknown.exception.js';
import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ICheckRunPlan } from '../interfaces/i-check-run-plan.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IPartialRunScope } from '../interfaces/i-partial-run-scope.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunDeliveries } from '../interfaces/i-run-deliveries.js';
import type { IRunFacts } from '../interfaces/i-run-facts.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { CheckFileLoaderService } from './check-file-loader.service.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { CheckPreflightService } from './check-preflight.service.js';
import { CheckRunContextService } from './check-run-context.service.js';
import type { CheckRunService } from './check-run.service.js';
import { CheckTransitionService } from './check-transition.service.js';
import { buildDeliveryDiagnostics } from './delivery-diagnostics.function.js';
import { HeartbeatService } from './heartbeat.service.js';
import type { NotificationService } from './notification.service.js';
import { requireMonitorLocation } from './monitor-location.function.js';
import { PartialRunWriterService } from './partial-run-writer.service.js';
import { QuorumService } from './quorum.service.js';
import { runChecks } from './run-checks.function.js';
import { RunComparisonService } from './run-comparison.service.js';
import { RunDeadlineService } from './run-deadline.service.js';
import { RunPersistenceService } from './run-persistence.service.js';
import { RunReportService } from './run-report.service.js';
import { createRunId } from './run-id.function.js';
import { createRunWriteProgress } from './run-write-progress.function.js';
import { ScheduleService } from './schedule.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackRunContextService } from './slack-run-context.service.js';

/**
 * Runs the selected checks once (F48, design §5): load, read the state, select by `names…` and `--due`, the SDK
 * model once and only if needed, pre-flight, at most `concurrency` checks at once, the one that ran longest ago first, until
 * the host's deadline is near (F50, appendix 2 §G), transitions, the alerts on every channel (M17 design §5.4), the state write, the redacted report and the HTML report file.
 *
 * @remarks
 * A run that lasts longer than 15 s also writes its finished checks while the others go ({@link PartialRunWriterService}).
 * An interrupted run (its signal aborted) before a channel accepts a message sends nothing and writes neither its last
 * state nor the report file (design §8.3); a change it had stored by then is marked as not told, so the next run tells it. A channel accepting a message is the commit point: from then on the run writes its
 * state and report even when interrupted, so a restart does not alert again. The state is written after delivery
 * whatever its result (decision U-7). Each result's `overlapSkipped` comes from the request (the daemon's count).
 */
export class MonitorRunService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly transitions = new CheckTransitionService();

  private readonly schedules = new ScheduleService();

  private readonly comparisons = new RunComparisonService();

  private readonly slackContext = new SlackRunContextService();

  private readonly reports = new RunReportService();

  private readonly redaction = new SecretRedactionService();

  private readonly contexts: CheckRunContextService;

  private readonly persistence: RunPersistenceService;

  private readonly partialWrites: PartialRunWriterService;

  private readonly quorum: QuorumService;

  private readonly heartbeats: HeartbeatService;

  /**
   * @param loader - reads the check files.
   * @param checkRunner - runs each check.
   * @param notifications - routes the checks to their alert channels and delivers the run's messages.
   * @param parts - the clock that stamps the report and the state, the requester of the heartbeat ping, the random source of the run id, the state and report stores, the run history store's factory, the SDK model loader
   *   and the validator source.
   */
  constructor(
    private readonly loader: CheckFileLoaderService,
    private readonly checkRunner: CheckRunService,
    private readonly notifications: NotificationService,
    private readonly parts: Pick<
      IMonitorModuleParts,
      | 'clock'
      | 'timer'
      | 'httpRequester'
      | 'stateStore'
      | 'reportStore'
      | 'createRunHistoryStore'
      | 'loadApiModel'
      | 'validatorSource'
    > &
      Pick<IMonitorRunnerParts, 'random'>,
  ) {
    this.contexts = new CheckRunContextService(
      new CheckPreflightService(this.diagnostics),
      parts.loadApiModel,
      parts.validatorSource,
    );
    this.persistence = new RunPersistenceService(parts);
    this.partialWrites = new PartialRunWriterService(this.persistence, parts.timer);
    this.quorum = new QuorumService(parts.createRunHistoryStore, parts.clock, parts.timer);
    this.heartbeats = new HeartbeatService(parts.httpRequester);
  }

  /**
   * Runs the selected checks once.
   *
   * @param request - the checks, the directory, the state and report files, the environment, the label and the SDK
   *   model's source.
   * @param signal - interrupts the run: the checks in flight end; before any Slack message is accepted nothing is
   *   sent and nothing more written, after one is the run still writes its state and report, so a restart does not alert again.
   * @returns the run's report, every string redacted; a failed check is a result in it, never a rejection.
   * @throws MonitorCheckUnknownException when a named check is not loaded; nothing runs then.
   * @throws MonitorLocationInvalidException when the request's location is outside the pattern; nothing runs then.
   */
  async run(request: IMonitorRunRequest, signal: AbortSignal): Promise<IMonitorRunReport> {
    requireMonitorLocation(request.location);
    const startedAt = this.parts.clock.now();
    const load = this.loader.load(request.checkDirectory);
    const named = this.selectNamed(load.checks, request.names);
    const stateRead = await this.parts.stateStore.read(request.statePath);
    const selected = request.isDueOnly
      ? this.schedules.selectDue(named, stateRead.state, request.names, startedAt)
      : named;
    const deadline = this.createDeadline(startedAt, request.hostTimeLimitMs);
    const contexts = await this.contexts.buildContexts(selected, load, request, deadline);
    const redactionSet = this.redaction.buildRedactionSet(
      request.environment,
      [...contexts.values()].flatMap(({ preflight }) =>
        preflight.redactionSet.secrets.map(({ name }) => name),
      ),
    );
    const scope: IPartialRunScope = {
      request,
      selected,
      loadedCheckNames: load.checks.map(({ file }) => file.name),
      schedulesByCheck: new Map(
        load.checks.flatMap(({ file, schedule }) =>
          schedule === null ? [] : [[file.name, schedule]],
        ),
      ),
      previous: stateRead.state,
      previousRevision: stateRead.revision,
      isStateUnreadable: stateRead.isAccessFailure === true,
      settings: load.settings,
      isSettingsInvalid: load.isSettingsInvalid,
      links: this.slackContext.resolveLinks(request, selected, redactionSet),
      deadline,
      progress: createRunWriteProgress(stateRead.revision),
    };
    const facts: IRunFacts = {
      runId: createRunId(startedAt, this.parts.random),
      startedAt,
      request,
      redactionSet,
      diagnostics: [
        ...load.diagnostics,
        ...this.buildStateDiagnostics(stateRead, request.statePath),
      ],
    };
    const input = await this.runSelected(facts, contexts, scope, signal);
    return signal.aborted
      ? this.reports.buildReport(input)
      : this.completeRun(input, scope, signal);
  }

  /**
   * Design §5 step 5: runs the checks, writing what has finished every 15 s (F50, appendix 2 §G).
   *
   * @returns the report input over every check, in load order whatever order they ran in.
   */
  private async runSelected(
    facts: IRunFacts,
    contexts: ReadonlyMap<ILoadedCheck, ICheckRunContext>,
    scope: IPartialRunScope,
    signal: AbortSignal,
  ): Promise<IRunReportInput> {
    const plan: ICheckRunPlan = {
      contexts,
      startOrder: this.schedules.orderByOldestRun(scope.selected, scope.previous),
      concurrency: facts.request.concurrency,
    };
    const executions = new Map<ILoadedCheck, ICheckExecution>();
    const readFinished = (): IRunReportInput =>
      this.mapToReportInput(
        facts,
        scope.selected.flatMap((check) => executions.get(check) ?? []),
      );
    await this.partialWrites.writeWhile(
      () => runChecks(this.checkRunner, plan, signal, executions),
      readFinished,
      scope,
      signal,
    );
    return readFinished();
  }

  /**
   * The report input of the checks that ended, redacted, before the transitions and the alerts.
   *
   * @param facts - what the run knew before its checks started.
   * @param executions - how each check ended.
   * @returns the input, finished now.
   */
  private mapToReportInput(
    { request, redactionSet, diagnostics, ...identity }: IRunFacts,
    executions: readonly ICheckExecution[],
  ): IRunReportInput {
    return this.reports.redact(
      {
        ...identity,
        location: request.location,
        label: request.label ?? defaultRunLabel,
        finishedAt: this.parts.clock.now(),
        results: executions.map(({ result }) => ({
          ...result,
          overlapSkipped: request.overlapSkippedByName.get(result.name) ?? 0,
        })),
        notifications: [],
        diagnostics: [...diagnostics, ...executions.flatMap((execution) => execution.diagnostics)],
      },
      redactionSet,
    );
  }

  /**
   * Design §5 steps 6–8 and the report file: transitions, the quorum across locations (M17 design 2 §7.5), notify,
   * then the state and the HTML report through {@link RunPersistenceService}, then the heartbeat (M17 design 2 §6.3),
   * after every write so it sees whether one failed.
   *
   * @returns the final report, with `recovered`, `missedRuns`, the notifications, the deliveries and the heartbeat
   *   set; any accepted message is the commit point, as a Slack one was. A run abandoned before that pings nothing.
   */
  private async completeRun(
    input: IRunReportInput,
    scope: IRunCompletionScope,
    signal: AbortSignal,
  ): Promise<IMonitorRunReport> {
    const comparison = this.comparisons.compareWithPrevious(input, scope);
    const { input: settled, transitions, intervals } = comparison;
    const quorum = await this.quorum.settle(settled, scope, intervals, signal);
    const transitioned = {
      ...settled,
      diagnostics: [...settled.diagnostics, ...(quorum?.diagnostics ?? [])],
    };
    const delivered = await this.notifications.deliver(
      this.reports.buildReport(transitioned),
      transitions,
      { ...scope, quorum },
      signal,
    );
    const notified = this.applyDeliveries(transitioned, delivered, scope);
    const report = this.reports.buildReport(notified);
    const isMessageAccepted = delivered.deliveries.some(
      ({ status }) => status === DeliveryStatus.sent,
    );
    if (signal.aborted && !isMessageAccepted) {
      return report;
    }
    const persisted = await this.persistence.persist(
      notified,
      this.quorum.applyClaimsToState(
        this.foldIncidents(this.comparisons.buildNextState(comparison, scope), delivered, quorum),
        quorum,
      ),
      transitions,
      scope,
    );
    return this.heartbeats.recordHeartbeat(persisted, scope, signal);
  }

  /**
   * Adds what the alert delivery came to onto the run's input: its deliveries, its notifications, and one diagnostic
   * per delivery that failed or whose secret was missing (M17 design §5.8).
   *
   * @param input - the run's input after the transitions and the quorum.
   * @param delivered - the notification service's outcome.
   * @param scope - the request, whose check directory locates `config.yml` in the diagnostics.
   * @returns a new input; `input` is left as it was.
   */
  private applyDeliveries(
    input: IRunReportInput,
    delivered: IRunDeliveries,
    scope: IRunCompletionScope,
  ): IRunReportInput {
    return {
      ...input,
      deliveries: delivered.deliveries,
      notifications: delivered.notifications,
      diagnostics: [
        ...input.diagnostics,
        ...buildDeliveryDiagnostics(
          delivered.deliveries,
          this.diagnostics,
          `${scope.request.checkDirectory}/${settingsFileName}`,
        ),
      ],
    };
  }

  /**
   * Folds what the PagerDuty events came to into the next state, a resolve this location claimed held open until a
   * channel takes it, then drops the channels no longer routed.
   */
  private foldIncidents(
    nextState: IMonitorState,
    delivered: IRunDeliveries,
    quorum: IQuorumOutcome | null,
  ): IMonitorState {
    const { incidentOutcomes, routedChannels } = delivered;
    return this.transitions.dropUnroutedIncidents(
      this.transitions.applyIncidentOutcomes(
        this.quorum.holdResolvesOpen(nextState, quorum, incidentOutcomes),
        incidentOutcomes,
      ),
      routedChannels,
    );
  }

  /**
   * Design §5 step 1: keeps the named checks, or every check when none is named.
   *
   * @throws MonitorCheckUnknownException naming each unknown name and the loaded ones.
   */
  private selectNamed(checks: readonly ILoadedCheck[], names: readonly string[]): ILoadedCheck[] {
    const known = new Set(checks.map((check) => check.file.name));
    const unknown = [...new Set(names)].filter((name) => !known.has(name));
    if (unknown.length > 0) {
      throw new MonitorCheckUnknownException(unknown, [...known].sort());
    }
    return checks.filter((check) => names.length === 0 || names.includes(check.file.name));
  }

  /** Design §5 step 4: an unreadable state file is a `Monitor/StateUnreadable` Warning, and reads as empty. */
  private buildStateDiagnostics(stateRead: IMonitorStateRead, statePath: string): IDiagnostic[] {
    if (stateRead.problem === null) {
      return [];
    }
    return [
      this.diagnostics.build(
        'Monitor/StateUnreadable',
        DiagnosticSeverity.warning,
        `The state cannot be read: ${stateRead.problem}. A state that cannot be reached is left as stored; one whose content is invalid is replaced.`,
        { file: statePath, line: 1, column: 1, keyPath: '' },
      ),
    ];
  }

  /** When the run must stop its checks and its alerts; `undefined` when its host sets no time limit. */
  private createDeadline(
    startedAt: Date,
    hostTimeLimitMs: number | null,
  ): RunDeadlineService | undefined {
    const { clock, timer } = this.parts;
    return hostTimeLimitMs === null
      ? undefined
      : new RunDeadlineService(clock, timer, startedAt, hostTimeLimitMs);
  }
}
