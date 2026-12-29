import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { missedRunGapFactor } from '../constants/monitor-defaults.constant.js';
import {
  quorumClaimConcurrency,
  quorumSettleTimeoutMs,
  quorumUnavailableCode,
} from '../constants/quorum.constant.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import { QuorumDecision } from '../enums/quorum-decision.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IPagerDutyIncidentOutcome } from '../interfaces/i-pagerduty-incident-outcome.js';
import type { IQuorumCheckVerdict } from '../interfaces/i-quorum-check-verdict.js';
import type { IQuorumClaimScope } from '../interfaces/i-quorum-claim-scope.js';
import type { IQuorumProgress } from '../interfaces/i-quorum-progress.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IQuorumRule } from '../interfaces/i-quorum-rule.js';
import type { IQuorumTally } from '../interfaces/i-quorum-tally.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { IScheduleInterval } from '../interfaces/i-schedule-interval.js';
import type { ITimer } from '../ports/timer.port.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { QuorumClaimService } from './quorum-claim.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';

/** A failure's name and message, never a stored object's content. */
const describeFailure = (error: unknown): string =>
  error instanceof Error ? error.message : 'the store failed';

/** Code-unit order, so the stored location lists never depend on the host's locale. */
const compareText = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

/**
 * Decides, across locations and without a coordinator, which location sends each change of a check (F48 M17, design 2
 * §7.5, G-19 (a), G-20): reads every location's summary, decides each check from the fresh results, and claims a
 * change with a create-only write in the shared history store.
 *
 * @remarks
 * Opt-in: with `quorum.minFailingLocations` unset or `1`, an invalid `config.yml`, or `--no-notify`, {@link settle}
 * answers `null` and every channel alerts as before M17.
 *
 * Fails open: a store that cannot be built, a summary that cannot be read, a claim that cannot be listed, a claim
 * write that fails for any reason but "exists", and a store that has not answered within `quorumSettleTimeoutMs` (or
 * a run interrupted meanwhile) make the check `alone`, so it alerts on its own as with `minFailingLocations: 1`, and
 * the run gains one `Monitor/QuorumUnavailable` (Warning). A coordination fault never suppresses an alert and never
 * delays one past the bound; at worst it duplicates one. Nothing here rejects into the run. The per-check claim is
 * `QuorumClaimService`'s.
 */
export class QuorumService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  private readonly claims = new QuorumClaimService();

  /**
   * @param createStore - builds the shared history store of the run's `--history`, which also keeps the claims.
   * @param clock - stamps each claim's `claimedAt`.
   * @param timer - bounds the quorum's wait on the store.
   */
  constructor(
    private readonly createStore: IMonitorModuleParts['createRunHistoryStore'],
    private readonly clock: IClock,
    private readonly timer: ITimer,
  ) {}

  /**
   * Settles the run's checks under the quorum: decides each, and claims each change it agrees with.
   *
   * @param input - the run's redacted results, its id and its start, which judges freshness.
   * @param scope - the request (location, history, runner interval, `--no-notify`), the settings and the previous state.
   * @param intervals - each scheduled check's interval.
   * @param signal - the run's; once it aborts, or after `quorumSettleTimeoutMs`, every check not yet settled alerts
   *   alone.
   * @returns one verdict per check and the run's `Monitor/QuorumUnavailable`; `null` when no quorum applies. Never
   *   rejects.
   */
  async settle(
    input: IRunReportInput,
    scope: IRunCompletionScope,
    intervals: readonly IScheduleInterval[],
    signal: AbortSignal,
  ): Promise<IQuorumOutcome | null> {
    const minFailingLocations = scope.settings.quorum?.minFailingLocations ?? 1;
    const isQuorum =
      minFailingLocations > 1 && !scope.isSettingsInvalid && scope.request.isNotifying;
    if (!isQuorum || input.runId === undefined) {
      return null;
    }
    const settled = new Map<string, IQuorumCheckVerdict>();
    const bound = new AbortController();
    const stop = (): void => bound.abort();
    signal.addEventListener('abort', stop, { once: true });
    await Promise.race([
      this.settleAll(input, scope, intervals, {
        settled,
        signal: bound.signal,
        runId: input.runId,
      }),
      this.timer.wait(quorumSettleTimeoutMs, bound.signal),
    ]);
    bound.abort();
    signal.removeEventListener('abort', stop);
    const late = `the store did not answer within ${quorumSettleTimeoutMs / 1000} s`;
    const verdicts = input.results.map(({ name }) => settled.get(name) ?? this.toAlone(name, late));
    return this.toOutcome(verdicts, scope);
  }

  /**
   * Decides one check from its fresh results (design 2 §7.5 step 2).
   *
   * @param result - this location's result of the check, fresh by definition.
   * @param others - the other locations' summaries.
   * @param now - the run's start.
   * @param rule - this location, how old another location's result may be (the missed-run rule) and how many must
   *   fail.
   * @returns `failing` when at least `minFailingLocations` fresh results failed; `passing` when fewer did and one
   *   passed; `unknown` otherwise. A skipped check counts as failing, as it fails the run.
   */
  tallyCheck(
    result: IMonitorCheckResult,
    others: readonly IRunHistorySummary[],
    now: Date,
    rule: IQuorumRule,
  ): IQuorumTally {
    const fresh = others.flatMap((summary) => {
      const newest = summary.checks.find(({ name }) => name === result.name)?.recent.at(-1);
      const isFresh =
        newest !== undefined && now.getTime() - Date.parse(newest.startedAt) < rule.windowMs;
      return isFresh ? [{ location: summary.location, status: newest.status }] : [];
    });
    const results = [{ location: rule.location, status: result.status }, ...fresh];
    const failing = results.filter(({ status }) => status !== MonitorCheckStatus.passed);
    let decision = QuorumDecision.unknown;
    if (failing.length >= rule.minFailingLocations) {
      decision = QuorumDecision.failing;
    } else if (failing.length < results.length) {
      decision = QuorumDecision.passing;
    }
    return {
      decision,
      failingLocations: failing.map(({ location }) => location).sort(compareText),
      freshLocations: results.map(({ location }) => location).sort(compareText),
    };
  }

  /**
   * Notes each claim the run created or read in the next state, as the check's `lastClaimSeq` (appendix §C.3). A
   * resolve another location claimed closes this location's own incidents on the check: they were resolved there.
   *
   * @param state - the next state.
   * @param outcome - the run's quorum outcome; `null` leaves the state as it is.
   * @returns the state with each claimed check's `lastClaimSeq` set.
   */
  applyClaimsToState(state: IMonitorState, outcome: IQuorumOutcome | null): IMonitorState {
    if (outcome === null) {
      return state;
    }
    const claims = new Map(
      outcome.verdicts.flatMap(({ checkName, claim }): Array<[string, IAlertClaim]> =>
        claim === null ? [] : [[checkName, claim]],
      ),
    );
    return {
      ...state,
      checks: state.checks.map((entry): IMonitorCheckState => {
        const claim = claims.get(entry.name);
        if (claim === undefined) {
          return entry;
        }
        const isResolvedElsewhere =
          claim.kind === AlertClaimKind.resolve && claim.location !== outcome.location;
        const { openIncidents, ...rest } = entry;
        const kept = isResolvedElsewhere || openIncidents === undefined ? {} : { openIncidents };
        return { ...rest, ...kept, lastClaimSeq: claim.seq };
      }),
    };
  }

  /**
   * Keeps a resolve this location claimed open until a channel takes it (ruling R18): each PagerDuty channel the
   * resolve was sent to is noted open before the run's incident outcomes are folded in, so a resolve that failed
   * retryably stays open and the next passing run sends it again (`owned`).
   *
   * @param state - the next state, before the incident outcomes.
   * @param outcome - the run's quorum outcome; `null` leaves the state as it is.
   * @param incidentOutcomes - what each PagerDuty event of the run came to.
   * @returns the state with those channels open on each resolved check.
   */
  holdResolvesOpen(
    state: IMonitorState,
    outcome: IQuorumOutcome | null,
    incidentOutcomes: readonly IPagerDutyIncidentOutcome[],
  ): IMonitorState {
    const resolved = new Set(
      (outcome?.verdicts ?? [])
        .filter(({ role }) => role === QuorumAlertRole.resolved)
        .map(({ checkName }) => checkName),
    );
    const channelsByCheck = new Map<string, string[]>();
    for (const { checkName, channelName, action } of incidentOutcomes) {
      if (resolved.has(checkName) && action === PagerDutyEventAction.resolve) {
        channelsByCheck.set(checkName, [...(channelsByCheck.get(checkName) ?? []), channelName]);
      }
    }
    return {
      ...state,
      checks: state.checks.map((entry) => {
        const channels = channelsByCheck.get(entry.name);
        if (channels === undefined) {
          return entry;
        }
        const open = [...new Set([...(entry.openIncidents ?? []), ...channels])].sort(compareText);
        return { ...entry, openIncidents: open };
      }),
    };
  }

  /**
   * Builds the shared store and reads every location's summary, once per run (design 2 §7.5 step 1).
   *
   * @returns the claim scope; or why the quorum cannot be read, when there is no `--history`, the store cannot be
   *   built, or any summary cannot be read.
   */
  private async readClaimScope(
    runId: string,
    scope: IRunCompletionScope,
  ): Promise<IQuorumClaimScope | string> {
    const { history, location, runnerIntervalMs } = scope.request;
    if (history === null) {
      return 'no --history names the store the locations share';
    }
    let store: ReturnType<IMonitorModuleParts['createRunHistoryStore']>;
    try {
      store = this.createStore(history);
    } catch (error) {
      return `the store cannot be built: ${describeFailure(error)}`;
    }
    const reads = await store
      .listSummaries()
      .catch((error: unknown) => [
        { summary: null, problem: describeFailure(error), revision: null, isAccessFailure: true },
      ]);
    const unreadable = reads.find(({ problem }) => problem !== null)?.problem;
    if (unreadable !== undefined && unreadable !== null) {
      return `a summary cannot be read: ${unreadable}`;
    }
    return {
      store,
      others: reads.flatMap(({ summary }) =>
        summary === null || summary.location === location ? [] : [summary],
      ),
      location,
      runId,
      claimedAt: this.clock.now().toISOString(),
      previous: scope.previous,
      minFailingLocations: scope.settings.quorum?.minFailingLocations ?? 1,
      runnerIntervalMs,
    };
  }

  /**
   * Reads the summaries, then tallies and claims every check, `quorumClaimConcurrency` at a time, noting each verdict
   * in `progress.settled` as it is reached, so a bound that ends the wait keeps every verdict reached before it. No
   * batch starts once `progress.signal` aborted. A check with no interval alerts alone.
   */
  private async settleAll(
    input: IRunReportInput,
    scope: IRunCompletionScope,
    intervals: readonly IScheduleInterval[],
    progress: IQuorumProgress,
  ): Promise<void> {
    const claimScope = await this.readClaimScope(progress.runId, scope);
    if (typeof claimScope === 'string') {
      for (const { name } of input.results) {
        progress.settled.set(name, this.toAlone(name, claimScope));
      }
      return;
    }
    const settleOne = async (result: IMonitorCheckResult): Promise<void> => {
      const verdict = await this.settleCheck(result, input.startedAt, intervals, claimScope);
      progress.settled.set(result.name, verdict);
    };
    for (let start = 0; start < input.results.length; start += quorumClaimConcurrency) {
      if (progress.signal.aborted) {
        return;
      }
      await Promise.all(input.results.slice(start, start + quorumClaimConcurrency).map(settleOne));
    }
  }

  /**
   * Tallies one check over the fresh results and claims it; a check with no interval alerts alone. A check this location
   * did not run is held: it has nothing to say, and the other locations decide without it.
   */
  private settleCheck(
    result: IMonitorCheckResult,
    now: Date,
    intervals: readonly IScheduleInterval[],
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> | IQuorumCheckVerdict {
    if (result.status === MonitorCheckStatus.notRun) {
      return { checkName: result.name, role: QuorumAlertRole.held, claim: null, problem: null };
    }
    const intervalMs =
      intervals.find(({ checkName }) => checkName === result.name)?.intervalMs ?? 0;
    const windowMs = missedRunGapFactor * Math.max(intervalMs, scope.runnerIntervalMs ?? 0);
    if (windowMs === 0) {
      const problem = 'it has no schedule, so no other location can be judged fresh';
      return this.toAlone(result.name, problem);
    }
    const rule = {
      location: scope.location,
      windowMs,
      minFailingLocations: scope.minFailingLocations,
    };
    return this.claims.claimCheck(result, this.tallyCheck(result, scope.others, now, rule), scope);
  }

  /** A verdict alerting alone, for a problem the quorum met. */
  private toAlone(checkName: string, problem: string): IQuorumCheckVerdict {
    return { checkName, role: QuorumAlertRole.alone, claim: null, problem };
  }

  /** The outcome: the verdicts, and one redacted `Monitor/QuorumUnavailable` naming the checks that alert alone. */
  private toOutcome(verdicts: IQuorumCheckVerdict[], scope: IRunCompletionScope): IQuorumOutcome {
    const alone = verdicts.filter(({ role }) => role === QuorumAlertRole.alone);
    const [first] = alone;
    const diagnostics: IDiagnostic[] =
      first === undefined
        ? []
        : [
            this.diagnostics.build(
              quorumUnavailableCode,
              DiagnosticSeverity.warning,
              this.redaction.redact(
                `The quorum cannot be read or claimed for ${alone.map(({ checkName }) => checkName).join(', ')}, so this location alerts alone: ${first.problem ?? 'the store gave no reason'}.`,
                scope.links.redactionSet,
              ),
              {
                file: scope.request.history ?? 'monitors/config.yml',
                line: 1,
                column: 1,
                keyPath: '',
              },
            ),
          ];
    return { location: scope.request.location, verdicts, diagnostics };
  }
}
