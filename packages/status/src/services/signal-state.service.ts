import { checkRules } from '../constants/check-rules.constant.js';
import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { ICheckPasses } from '../interfaces/i-check-passes.js';
import type { ICheckVerdict } from '../interfaces/i-check-verdict.js';
import type { ISignal } from '../interfaces/i-signal.js';
import type { ISignalSource } from '../interfaces/i-signal-source.js';
import type { IWatchingCheck } from '../interfaces/i-watching-check.js';

/** Whether a check says that something is wrong now. */
const isFailingNow = (verdict: ICheckVerdict): boolean => verdict.isKnown && verdict.isFailingNow;

/** Whether a check says that all is well now. */
const isPassingNow = (verdict: ICheckVerdict): boolean => verdict.isKnown && !verdict.isFailingNow;

/** The first failure among some checks; `null` when none knows one. */
function findFirstFailure(verdicts: readonly ICheckVerdict[]): number | null {
  const starts = verdicts.flatMap(({ failingSince }) =>
    failingSince === null ? [] : [failingSince],
  );
  return starts.length === 0 ? null : Math.min(...starts);
}

/** When the last of some checks began to pass; `null` when none is known to have failed. */
function findLastRecovery(verdicts: readonly ICheckVerdict[]): number | null {
  const starts = verdicts.flatMap(({ passes }) =>
    typeof passes?.startedAtMs === 'number' ? [passes.startedAtMs] : [],
  );
  return starts.length === 0 ? null : Math.max(...starts);
}

/**
 * How often a check passed since a moment. The feed says how many passes there are in a row and when the first and the
 * newest were; those before the moment, such as before a silence, are taken off by the check's interval.
 */
function countPassesSince(passes: ICheckPasses | null, sinceMs: number): number {
  if (passes === null || passes.newestAtMs < sinceMs) return 0;
  const { startedAtMs, count, newestAtMs, intervalMs } = passes;
  if (startedAtMs !== null && startedAtMs >= sinceMs) return count;
  const afterMs = newestAtMs - sinceMs;
  return Math.min(count, 1 + Math.floor(afterMs / (intervalMs ?? checkRules.quietAfterMs)));
}

/**
 * Moves the state of a component by what its checks say (F50, appendix 2 §I, the signal table).
 *
 * @remarks
 * Pure: what it needs from the minute before is given to it. What follows from a state, such as a draft, is decided
 * elsewhere, from the state and never from the move into it.
 */
export class SignalStateService {
  /**
   * Works out the state for this minute.
   *
   * @remarks
   * Several moves can be made at once, so that a missed minute loses nothing. Only `failing` is never passed through: an
   * outage that began and was over between two looks is seen for one minute. One from before a silence is not, as nobody
   * needs a draft about what works again.
   *
   * @param source - the state before, and what the checks say.
   * @returns the state now.
   */
  resolveNext(source: ISignalSource): ISignal {
    const { previous: before, verdicts } = source;
    if (!verdicts.some(({ isKnown }) => isKnown)) {
      const { failingSince } = before;
      return { state: SignalState.unknown, failingSince, passingSince: null };
    }
    switch (before.state) {
      case SignalState.failing:
      case SignalState.clearing:
        return this.continueFailure(source, before);
      case SignalState.unknown:
        return verdicts.some(isFailingNow)
          ? this.watchForFailure(source, before)
          : this.returnFromSilence(source, before);
      case SignalState.passing:
      case SignalState.suspect:
        return this.watchForFailure(source, before);
    }
  }

  /**
   * Works out how bad it is while a component fails (F50, design part 2 §6.3).
   *
   * @param checks - the component's checks.
   * @param verdicts - what each of them says.
   * @returns the worst status that follows from the checks with a confirmed failure, or, while there is none, from those
   *   that fail now; `null` when no check fails.
   */
  resolveStatus(
    checks: readonly IWatchingCheck[],
    verdicts: readonly ICheckVerdict[],
  ): ComponentStatus | null {
    const confirmed = verdicts.filter((verdict) => verdict.isKnown && verdict.isConfirmed);
    const troubled = confirmed.length > 0 ? confirmed : verdicts.filter(isFailingNow);
    const fixedStatuses = new Map(
      checks.map(({ checkName, fixedStatus }) => [checkName, fixedStatus]),
    );
    const isEveryCheckDown =
      troubled.length === verdicts.length &&
      troubled.every(({ isUnbroken, isSlowOnly }) => isUnbroken && !isSlowOnly);
    const statuses = troubled.map(({ checkName, isSlowOnly }) => {
      const ownStatus = isSlowOnly
        ? ComponentStatus.degradedPerformance
        : ComponentStatus.partialOutage;
      const status = isEveryCheckDown ? ComponentStatus.majorOutage : ownStatus;
      return fixedStatuses.get(checkName) ?? status;
    });
    return componentStatusesFromWorst.find((status) => statuses.includes(status)) ?? null;
  }

  /**
   * The state after a silence in which nothing fails. One good run closes nothing, and what failed before it opens nothing:
   * the time counts from now.
   */
  private returnFromSilence(source: ISignalSource, before: ISignal): ISignal {
    const { nowMs } = source.rule;
    return source.isIncidentOpen
      ? this.clear(source, before, nowMs)
      : { state: SignalState.passing, failingSince: null, passingSince: nowMs };
  }

  /** The state of a component that had no confirmed failure a minute ago. */
  private watchForFailure(source: ISignalSource, before: ISignal): ISignal {
    const { verdicts } = source;
    const isAnyFailing = verdicts.some(isFailingNow);
    const failingSince = findFirstFailure(verdicts.filter(({ isConfirmed }) => isConfirmed));
    const isNewFailure = isAnyFailing || (failingSince ?? 0) > (before.passingSince ?? 0);
    if (failingSince !== null && isNewFailure) {
      return { state: SignalState.failing, failingSince, passingSince: null };
    }
    if (isAnyFailing) {
      return { state: SignalState.suspect, failingSince: null, passingSince: null };
    }
    return this.goOnPassing(source, before);
  }

  /** The state of a component that passes and had no confirmed failure. */
  private goOnPassing(source: ISignalSource, before: ISignal): ISignal {
    if (before.state === SignalState.suspect && source.isIncidentOpen) {
      return this.clear(source, before, findLastRecovery(source.verdicts) ?? source.rule.nowMs);
    }
    const { passingSince } = before;
    return { state: SignalState.passing, failingSince: null, passingSince };
  }

  /** The state after a confirmed failure that is not over: it lasts, is over soon, or is over. */
  private continueFailure(source: ISignalSource, before: ISignal): ISignal {
    const { verdicts, rule } = source;
    // A check that cannot run any more has not recovered.
    const isLasting = before.state === SignalState.failing && !verdicts.every(isPassingNow);
    if (isLasting || verdicts.some(isFailingNow)) {
      const failingSince = before.failingSince ?? findFirstFailure(verdicts);
      return { state: SignalState.failing, failingSince, passingSince: null };
    }
    const recoveredAtMs = findLastRecovery(verdicts) ?? before.passingSince ?? rule.nowMs;
    return this.clear(source, before, Math.max(recoveredAtMs, before.passingSince ?? 0));
  }

  /** The state of a component whose checks do not fail any more: over once the time and the passes are there. */
  private clear(
    { verdicts, rule }: ISignalSource,
    { failingSince }: ISignal,
    passingSince: number,
  ): ISignal {
    const isLongEnough = rule.nowMs - passingSince >= rule.clearMs;
    const isClear =
      isLongEnough &&
      verdicts.every(
        (verdict) =>
          isPassingNow(verdict) &&
          countPassesSince(verdict.passes, passingSince) >= checkRules.clearPasses,
      );
    return isClear
      ? { state: SignalState.passing, failingSince: null, passingSince }
      : { state: SignalState.clearing, failingSince, passingSince };
  }
}
