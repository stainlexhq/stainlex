import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { defaultRunLabel } from '../constants/monitor-defaults.constant.js';
import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckUnknownException } from '../exceptions/monitor-check-unknown.exception.js';
import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IPreflightScope } from '../interfaces/i-preflight-scope.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunDeliveries } from '../interfaces/i-run-deliveries.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { CheckFileLoaderService } from './check-file-loader.service.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { CheckPreflightService } from './check-preflight.service.js';
import type { CheckRunService } from './check-run.service.js';
import { CheckTransitionService } from './check-transition.service.js';
import { buildDeliveryDiagnostics } from './delivery-diagnostics.function.js';
import { HeartbeatService } from './heartbeat.service.js';
import type { NotificationService } from './notification.service.js';
import { requireMonitorLocation } from './monitor-location.function.js';
import { QuorumService } from './quorum.service.js';
import { RunPersistenceService } from './run-persistence.service.js';
import { RunReportService } from './run-report.service.js';
import { createRunId } from './run-id.function.js';
import { ScheduleService } from './schedule.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackRunContextService } from './slack-run-context.service.js';

/**
 * Runs the selected checks once (F48, design §5): load, read the state, select by `names…` and `--due`, the SDK
 * model once and only if needed, pre-flight, at most four checks at once, transitions, the alerts on every channel
 * (M17 design §5.4), the state write, the redacted report and the HTML report file.
 *
 * @remarks
 * An interrupted run (its signal aborted) before a channel accepts a message sends nothing and writes neither the state
 * nor the report file (design §8.3). A channel accepting a message is the commit point: from then on the run writes its
 * state and report even when interrupted, so a restart does not alert again. The state is written after delivery
 * whatever its result (decision U-7). Each result's `overlapSkipped` comes from the request (the daemon's count).
 */
export class MonitorRunService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly preflights = new CheckPreflightService(this.diagnostics);

  private readonly transitions = new CheckTransitionService();

  private readonly schedules = new ScheduleService();

  private readonly slackContext = new SlackRunContextService();

  private readonly reports = new RunReportService();

  private readonly redaction = new SecretRedactionService();

  private readonly persistence: RunPersistenceService;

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
    this.persistence = new RunPersistenceService(parts);
    this.quorum = new QuorumService(parts.createRunHistoryStore, parts.clock, parts.timer);
    this.heartbeats = new HeartbeatService(parts.httpRequester);
  }

  /**
   * Runs the selected checks once.
   *
   * @param request - the checks, the directory, the state and report files, the environment, the label and the SDK
   *   model's source.
   * @param signal - interrupts the run: the checks in flight end; before any Slack message is accepted nothing is
   *   sent or written, after one is the run still writes its state and report, so a restart does not alert again.
   * @returns the run's report, every string redacted; a failed check is a result in it, never a rejection.
   * @throws MonitorCheckUnknownException when a named check is not loaded; nothing runs then.
   * @throws MonitorLocationInvalidException when the request's location is outside the pattern; nothing runs then.
   */
  async run(request: IMonitorRunRequest, signal: AbortSignal): Promise<IMonitorRunReport> {
    requireMonitorLocation(request.location);
    const startedAt = this.parts.clock.now();
    const runId = createRunId(startedAt, this.parts.random);
    const load = this.loader.load(request.checkDirectory);
    const named = this.selectNamed(load.checks, request.names);
    const stateRead = await this.parts.stateStore.read(request.statePath);
    const selected = request.isDueOnly
      ? this.schedules.selectDue(named, stateRead.state, request.names, startedAt)
      : named;
    const scope = await this.buildPreflightScope(selected, load, request);
    const contexts = this.buildCheckRunContexts(selected, scope);
    const redactionSet = this.redaction.buildRedactionSet(
      request.environment,
      [...contexts.values()].flatMap(({ preflight }) =>
        preflight.redactionSet.secrets.map(({ name }) => name),
      ),
    );
    const executions = await this.runChecks(contexts, request.concurrency, signal);
    const input = this.reports.redact(
      {
        runId,
        location: request.location,
        label: request.label ?? defaultRunLabel,
        startedAt,
        finishedAt: this.parts.clock.now(),
        results: executions.map(({ result }) => ({
          ...result,
          overlapSkipped: request.overlapSkippedByName.get(result.name) ?? 0,
        })),
        notifications: [],
        diagnostics: [
          ...load.diagnostics,
          ...this.buildStateDiagnostics(stateRead, request.statePath),
          ...executions.flatMap(({ diagnostics }) => diagnostics),
        ],
      },
      redactionSet,
    );
    if (signal.aborted) {
      return this.reports.buildReport(input);
    }
    return this.completeRun(
      input,
      {
        request,
        selected,
        previous: stateRead.state,
        previousRevision: stateRead.revision,
        isStateUnreadable: stateRead.isAccessFailure === true,
        settings: load.settings,
        isSettingsInvalid: load.isSettingsInvalid,
        links: this.slackContext.resolveLinks(request, selected, redactionSet),
      },
      signal,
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
    const now = input.startedAt;
    const intervals = this.schedules.resolveIntervals(scope.selected, scope.previous, now);
    const transitions = this.transitions.computeTransitions({
      previous: scope.previous,
      results: input.results,
      now,
      runnerIntervalMs: scope.request.runnerIntervalMs,
      intervals,
    });
    const settled = { ...input, results: this.applyTransitions(input.results, transitions) };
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
        this.foldIncidents(
          this.transitions.toNextState(scope.previous, report.checks, now, intervals),
          delivered,
          quorum,
        ),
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

  /** Sets each result's `recovered` and `missedRuns` from its transition, their one owner (appendix 2 §K.4). */
  private applyTransitions(
    results: readonly IMonitorCheckResult[],
    transitions: readonly ICheckTransition[],
  ): IMonitorCheckResult[] {
    return results.map((result) => {
      const transition = transitions.find(({ checkName }) => checkName === result.name);
      return {
        ...result,
        recovered: transition?.isRecovered ?? false,
        missedRuns: transition?.missedRuns ?? 0,
      };
    });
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

  /** The pre-flight's inputs, with the SDK model loaded once when a selected check needs it (design §5 step 2). */
  private async buildPreflightScope(
    selected: readonly ILoadedCheck[],
    load: ICheckFileLoad,
    request: IMonitorRunRequest,
  ): Promise<IPreflightScope> {
    const scope: IPreflightScope = {
      environment: request.environment,
      environmentName: request.environmentName,
      environmentsFile: load.environments,
      apiModel: null,
    };
    if (!selected.some((check) => this.preflights.requiresApiModel(check, scope))) {
      return scope;
    }
    return { ...scope, apiModel: await this.parts.loadApiModel.load(request.buildSource) };
  }

  /**
   * Pre-flights each check and builds its run context; every check shares the validator source and the run's one
   * lookup cache.
   *
   * @returns each check's context, in the order given.
   */
  private buildCheckRunContexts(
    selected: readonly ILoadedCheck[],
    scope: IPreflightScope,
  ): Map<ILoadedCheck, ICheckRunContext> {
    const schemaCache: ICheckRunContext['schemaCache'] = new Map();
    return new Map(
      selected.map((check) => [
        check,
        {
          preflight: this.preflights.preflight(check, scope),
          environment: scope.environment,
          environmentConfig: this.preflights.resolveEnvironmentConfig(check, scope),
          apiModel: scope.apiModel,
          validatorSource: this.parts.validatorSource,
          schemaCache,
        },
      ]),
    );
  }

  /**
   * Runs the checks, at most `concurrency` at once, a whole number from 1; an aborted signal ends the steps in flight.
   *
   * @returns one execution per check, in the order given.
   */
  private async runChecks(
    contexts: ReadonlyMap<ILoadedCheck, ICheckRunContext>,
    concurrency: number,
    signal: AbortSignal,
  ): Promise<ICheckExecution[]> {
    const executions: ICheckExecution[] = [];
    const queue = [...contexts].entries();
    const runQueued = async (): Promise<void> => {
      for (const [index, [check, context]] of queue) {
        executions[index] = await this.checkRunner.runCheck(check, context, signal);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, contexts.size) }, runQueued));
    return executions;
  }
}
