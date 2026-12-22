import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { missedRunGapFactor } from '../constants/monitor-defaults.constant.js';
import { quorumClaimConcurrency, quorumUnavailableCode } from '../constants/quorum.constant.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import { QuorumDecision } from '../enums/quorum-decision.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IQuorumCheckVerdict } from '../interfaces/i-quorum-check-verdict.js';
import type { IQuorumClaimScope } from '../interfaces/i-quorum-claim-scope.js';
import type { IQuorumOutcome } from '../interfaces/i-quorum-outcome.js';
import type { IQuorumRule } from '../interfaces/i-quorum-rule.js';
import type { IQuorumTally } from '../interfaces/i-quorum-tally.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { IScheduleInterval } from '../interfaces/i-schedule-interval.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { toOpenClaim } from './open-claim.function.js';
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
 * Fails open: a store that cannot be built, a summary that cannot be read, a claim that cannot be listed, and a claim
 * write that fails for any reason but "exists" make the check `alone`, so it alerts on its own as with
 * `minFailingLocations: 1`, and the run gains one `Monitor/QuorumUnavailable` (Warning). A coordination fault never
 * suppresses an alert; at worst it duplicates one. Nothing here rejects into the run.
 *
 * A location claims only a change its own result shows (a failure to open, a pass to resolve), because it sends the
 * message from its own result; a location that disagrees leaves the change to one that agrees.
 */
export class QuorumService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  /**
   * @param createStore - builds the shared history store of the run's `--history`, which also keeps the claims.
   * @param clock - stamps each claim's `claimedAt`.
   */
  constructor(
    private readonly createStore: IMonitorModuleParts['createRunHistoryStore'],
    private readonly clock: IClock,
  ) {}

  /**
   * Settles the run's checks under the quorum: decides each, and claims each change it agrees with.
   *
   * @param input - the run's redacted results, its id and its start, which judges freshness.
   * @param scope - the request (location, history, runner interval, `--no-notify`), the settings and the previous state.
   * @param intervals - each scheduled check's interval.
   * @returns one verdict per check and the run's `Monitor/QuorumUnavailable`; `null` when no quorum applies. Never
   *   rejects.
   */
  async settle(
    input: IRunReportInput,
    scope: IRunCompletionScope,
    intervals: readonly IScheduleInterval[],
  ): Promise<IQuorumOutcome | null> {
    const minFailingLocations = scope.settings.quorum?.minFailingLocations ?? 1;
    const isQuorum =
      minFailingLocations > 1 && !scope.isSettingsInvalid && scope.request.isNotifying;
    if (!isQuorum || input.runId === undefined) {
      return null;
    }
    const claimScope = await this.readClaimScope(input.runId, scope);
    if (typeof claimScope === 'string') {
      const verdicts = input.results.map(({ name }) =>
        this.toVerdict(name, QuorumAlertRole.alone, null, claimScope),
      );
      return this.toOutcome(verdicts, scope);
    }
    return this.toOutcome(await this.settleChecks(input, intervals, claimScope), scope);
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
   * Notes each claim the run created or read in the next state, as the check's `lastClaimSeq` (appendix §C.3).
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
      outcome.verdicts.flatMap(({ checkName, claim }): Array<[string, number]> =>
        claim === null ? [] : [[checkName, claim.seq]],
      ),
    );
    return {
      ...state,
      checks: state.checks.map((entry) => {
        const seq = claims.get(entry.name);
        return seq === undefined ? entry : { ...entry, lastClaimSeq: seq };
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

  /** Tallies and claims every check, `quorumClaimConcurrency` at a time; a check with no interval alerts alone. */
  private async settleChecks(
    input: IRunReportInput,
    intervals: readonly IScheduleInterval[],
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict[]> {
    const settleOne = (result: IMonitorCheckResult): Promise<IQuorumCheckVerdict> => {
      const intervalMs =
        intervals.find(({ checkName }) => checkName === result.name)?.intervalMs ?? 0;
      const windowMs = missedRunGapFactor * Math.max(intervalMs, scope.runnerIntervalMs ?? 0);
      if (windowMs === 0) {
        const problem = 'it has no schedule, so no other location can be judged fresh';
        return Promise.resolve(this.toVerdict(result.name, QuorumAlertRole.alone, null, problem));
      }
      const rule = {
        location: scope.location,
        windowMs,
        minFailingLocations: scope.minFailingLocations,
      };
      return this.claimCheck(
        result,
        this.tallyCheck(result, scope.others, input.startedAt, rule),
        scope,
      );
    };
    const verdicts: IQuorumCheckVerdict[] = [];
    for (let start = 0; start < input.results.length; start += quorumClaimConcurrency) {
      const batch = input.results.slice(start, start + quorumClaimConcurrency);
      verdicts.push(...(await Promise.all(batch.map(settleOne))));
    }
    return verdicts;
  }

  /**
   * Compares a check's decision with its last seen claim and claims the change (design 2 §7.5 steps 3 and 4). The
   * newest claim is listed only when the decision differs from the last one seen, so an unchanged check costs nothing.
   */
  private async claimCheck(
    result: IMonitorCheckResult,
    tally: IQuorumTally,
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> {
    const name = result.name;
    const lastSeen = this.readLastSeen(scope, name);
    if (!this.isClaimDue(result, tally, lastSeen)) {
      return this.toVerdict(name, QuorumAlertRole.held, null, null);
    }
    let latest: IAlertClaim | null;
    try {
      latest = await scope.store.latestClaim(name);
    } catch (error) {
      const problem = `its claims cannot be read: ${describeFailure(error)}`;
      return this.toVerdict(name, QuorumAlertRole.alone, null, problem);
    }
    const latestSeq = latest?.seq ?? 0;
    if ((latest?.kind === AlertClaimKind.open) === (tally.decision === QuorumDecision.failing)) {
      const role = latestSeq > lastSeen ? QuorumAlertRole.deduplicated : QuorumAlertRole.held;
      return this.toVerdict(name, role, latest, null);
    }
    return this.createClaim(this.buildClaim(name, tally, latestSeq + 1, scope), scope);
  }

  /** The `seq` of the newest claim of a check the previous run saw; `0` when it saw none. */
  private readLastSeen(scope: IQuorumClaimScope, name: string): number {
    return scope.previous.checks.find((entry) => entry.name === name)?.lastClaimSeq ?? 0;
  }

  /**
   * Whether a check's decision calls for a claim: it is known, it differs from the last claim seen (an open claim
   * while failing, none or a resolve while passing, needs nothing), and this location's own result shows it.
   */
  private isClaimDue(result: IMonitorCheckResult, tally: IQuorumTally, lastSeen: number): boolean {
    if (tally.decision === QuorumDecision.unknown) {
      return false;
    }
    const isOpening = tally.decision === QuorumDecision.failing;
    const isOwnFailing = result.status !== MonitorCheckStatus.passed;
    return isOpening !== (toOpenClaim(lastSeen) !== null) && isOpening === isOwnFailing;
  }

  /** Creates the next claim: created sends the change; exists defers to the winner; anything else alerts alone. */
  private async createClaim(
    claim: IAlertClaim,
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> {
    const created = await scope.store
      .createClaim(claim)
      .catch(() => ClaimCreateOutcome.unavailable);
    if (created === ClaimCreateOutcome.created) {
      const role =
        claim.kind === AlertClaimKind.open ? QuorumAlertRole.opened : QuorumAlertRole.resolved;
      return this.toVerdict(claim.check, role, claim, null);
    }
    if (created === ClaimCreateOutcome.unavailable) {
      return this.toVerdict(
        claim.check,
        QuorumAlertRole.alone,
        null,
        `claim ${claim.seq} cannot be written`,
      );
    }
    const winner = await scope.store.latestClaim(claim.check).catch(() => null);
    if (winner === null || winner.seq < claim.seq) {
      const problem = `claim ${claim.seq} exists but cannot be read`;
      return this.toVerdict(claim.check, QuorumAlertRole.alone, null, problem);
    }
    return this.toVerdict(claim.check, QuorumAlertRole.deduplicated, winner, null);
  }

  /** The claim this location would create for a check's change: `open` when failing, else `resolve`. */
  private buildClaim(
    check: string,
    tally: IQuorumTally,
    seq: number,
    scope: IQuorumClaimScope,
  ): IAlertClaim {
    return {
      check,
      seq,
      kind:
        tally.decision === QuorumDecision.failing ? AlertClaimKind.open : AlertClaimKind.resolve,
      location: scope.location,
      claimedAt: scope.claimedAt,
      runId: scope.runId,
      failingLocations: tally.failingLocations,
      freshLocations: tally.freshLocations,
    };
  }

  /** A verdict. */
  private toVerdict(
    checkName: string,
    role: QuorumAlertRole,
    claim: IAlertClaim | null,
    problem: string | null,
  ): IQuorumCheckVerdict {
    return { checkName, role, claim, problem };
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
