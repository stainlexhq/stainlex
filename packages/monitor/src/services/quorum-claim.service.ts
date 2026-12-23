import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { ClaimCreateOutcome } from '../enums/claim-create-outcome.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { QuorumAlertRole } from '../enums/quorum-alert-role.enum.js';
import { QuorumDecision } from '../enums/quorum-decision.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IQuorumCheckVerdict } from '../interfaces/i-quorum-check-verdict.js';
import type { IQuorumClaimScope } from '../interfaces/i-quorum-claim-scope.js';
import type { IQuorumTally } from '../interfaces/i-quorum-tally.js';
import { toOpenClaim } from './open-claim.function.js';

/** A failure's message, never a stored object's content. */
const describeFailure = (error: unknown): string =>
  error instanceof Error ? error.message : 'the store failed';

/**
 * Compares one check's quorum decision with the check's last claim and claims the change (F48 M17, design 2 §7.5
 * steps 3 and 4), for `QuorumService`.
 *
 * @remarks
 * The newest claim is listed whenever the claim this location last saw may not be the newest: while the quorum fails
 * and this location's own result fails too (an incident in progress: one listing per failing check per run), while it
 * passes with an open claim seen, and whenever another location's summary has seen a newer claim (`lastClaimSeq`). A
 * steady passing check costs nothing. A location claims only a change its own result shows, as it sends the message
 * from its own result; the location that created the newest claim keeps its channels' own retries and repeats
 * (`owned`), so a failed delivery is retried there as without a quorum, and every other location stays quiet.
 */
export class QuorumClaimService {
  /**
   * Settles one check.
   *
   * @param result - this location's result of the check.
   * @param tally - the decision from every location's fresh result.
   * @param scope - the store, the other summaries, this run's identity and the previous state.
   * @returns the check's verdict; `alone` with the problem when the claims cannot be read or written. Never rejects.
   */
  async claimCheck(
    result: IMonitorCheckResult,
    tally: IQuorumTally,
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> {
    const checkName = result.name;
    if (tally.decision === QuorumDecision.unknown) {
      return { checkName, role: QuorumAlertRole.held, claim: null, problem: null };
    }
    if (!this.isListingDue(result, tally, scope)) {
      return this.settleUnlisted(result, scope);
    }
    let latest: IAlertClaim | null;
    try {
      latest = await scope.store.latestClaim(checkName);
    } catch (error) {
      const problem = `its claims cannot be read: ${describeFailure(error)}`;
      return { checkName, role: QuorumAlertRole.alone, claim: null, problem };
    }
    return this.settleAgainst(result, tally, latest, scope);
  }

  /**
   * Whether the newest claim must be listed: this location's own result agrees with a failing decision, or with a
   * passing one while it last saw an open claim, or another location has seen a newer claim than this one.
   */
  private isListingDue(
    result: IMonitorCheckResult,
    tally: IQuorumTally,
    scope: IQuorumClaimScope,
  ): boolean {
    const isFailing = tally.decision === QuorumDecision.failing;
    const isOwnAgreeing = isFailing === (result.status !== MonitorCheckStatus.passed);
    const lastSeen = this.readLastSeen(scope, result.name);
    const newestSeen = Math.max(
      0,
      ...scope.others.map(
        ({ checks }) => checks.find(({ name }) => name === result.name)?.lastClaimSeq ?? 0,
      ),
    );
    const isOpenSeen = toOpenClaim(lastSeen) !== null;
    return newestSeen > lastSeen || (isOwnAgreeing && (isFailing || isOpenSeen));
  }

  /**
   * A passing check whose newest claim seen is this location's resolve and whose own state still holds an incident
   * open keeps its channels (`owned`): the resolve it sent failed and is retried, as without a quorum. Otherwise held.
   */
  private settleUnlisted(
    result: IMonitorCheckResult,
    scope: IQuorumClaimScope,
  ): IQuorumCheckVerdict {
    const entry = scope.previous.checks.find(({ name }) => name === result.name);
    const isResolvePending =
      result.status === MonitorCheckStatus.passed && this.isResolveHeldOpen(entry);
    const role = isResolvePending ? QuorumAlertRole.owned : QuorumAlertRole.held;
    return { checkName: result.name, role, claim: null, problem: null };
  }

  /** Whether the newest claim a state entry saw is a resolve while the entry still holds an incident open. */
  private isResolveHeldOpen(entry: IMonitorCheckState | undefined): boolean {
    const lastSeen = entry?.lastClaimSeq ?? 0;
    const openIncidents = entry?.openIncidents ?? [];
    return lastSeen > 0 && toOpenClaim(lastSeen) === null && openIncidents.length > 0;
  }

  /**
   * Compares the decision with the newest claim: when it already says the same, the location that created it keeps
   * its channels and a newer claim than this location saw is recorded as sent elsewhere; when it says otherwise, this
   * location claims the change if its own result shows it.
   */
  private settleAgainst(
    result: IMonitorCheckResult,
    tally: IQuorumTally,
    latest: IAlertClaim | null,
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> | IQuorumCheckVerdict {
    const checkName = result.name;
    const isFailing = tally.decision === QuorumDecision.failing;
    const isOwnAgreeing = isFailing === (result.status !== MonitorCheckStatus.passed);
    if ((latest?.kind === AlertClaimKind.open) !== isFailing) {
      return isOwnAgreeing
        ? this.createClaim(this.buildClaim(checkName, tally, (latest?.seq ?? 0) + 1, scope), scope)
        : { checkName, role: QuorumAlertRole.held, claim: latest, problem: null };
    }
    if (latest === null) {
      return { checkName, role: QuorumAlertRole.held, claim: null, problem: null };
    }
    return {
      checkName,
      role: this.decideStandingRole(latest, isOwnAgreeing, scope),
      claim: latest,
      problem: null,
    };
  }

  /**
   * The role under a newest claim that already says what the quorum decided: `owned` for the location that created
   * it while its own result agrees, `deduplicated` for a claim newer than this location saw, else `held`.
   */
  private decideStandingRole(
    latest: IAlertClaim,
    isOwnAgreeing: boolean,
    scope: IQuorumClaimScope,
  ): QuorumAlertRole {
    if (latest.location === scope.location && isOwnAgreeing) {
      return QuorumAlertRole.owned;
    }
    return latest.seq > this.readLastSeen(scope, latest.check)
      ? QuorumAlertRole.deduplicated
      : QuorumAlertRole.held;
  }

  /** The `seq` of the newest claim of a check the previous run saw; `0` when it saw none. */
  private readLastSeen(scope: IQuorumClaimScope, name: string): number {
    return scope.previous.checks.find((entry) => entry.name === name)?.lastClaimSeq ?? 0;
  }

  /**
   * Creates the next claim: created sends the change; exists defers to the winner (recorded as sent elsewhere only
   * when the winner claimed the same change); anything else alerts alone.
   */
  private async createClaim(
    claim: IAlertClaim,
    scope: IQuorumClaimScope,
  ): Promise<IQuorumCheckVerdict> {
    const checkName = claim.check;
    const created = await scope.store
      .createClaim(claim)
      .catch(() => ClaimCreateOutcome.unavailable);
    if (created === ClaimCreateOutcome.created) {
      const role =
        claim.kind === AlertClaimKind.open ? QuorumAlertRole.opened : QuorumAlertRole.resolved;
      return { checkName, role, claim, problem: null };
    }
    if (created === ClaimCreateOutcome.unavailable) {
      const problem = `claim ${claim.seq} cannot be written`;
      return { checkName, role: QuorumAlertRole.alone, claim: null, problem };
    }
    const winner = await scope.store.latestClaim(checkName).catch(() => null);
    if (winner === null || winner.seq < claim.seq) {
      const problem = `claim ${claim.seq} exists but cannot be read`;
      return { checkName, role: QuorumAlertRole.alone, claim: null, problem };
    }
    const role = winner.kind === claim.kind ? QuorumAlertRole.deduplicated : QuorumAlertRole.held;
    return { checkName, role, claim: winner, problem: null };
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
}
