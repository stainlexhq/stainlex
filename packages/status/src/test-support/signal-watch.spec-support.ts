import type { IStatusFeed } from '@stainlex/monitor';

import type { ComponentStatus } from '../enums/component-status.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { ICheckVerdict } from '../interfaces/i-check-verdict.js';
import type { ISignal } from '../interfaces/i-signal.js';
import type { IWatchingCheck } from '../interfaces/i-watching-check.js';
import { CheckVerdictService } from '../services/check-verdict.service.js';
import { SignalStateService } from '../services/signal-state.service.js';
import { type IRecordedFeed, recordingStartMs } from './recorded-feeds.spec-support.js';

const minuteMs = 60_000;

/** What is said of a component at one minute. */
export interface IWatchedMinute extends ISignal {
  /** The minute, counted from the start of the recordings. */
  minute: number;
  /** How bad it is. */
  status: ComponentStatus | null;
  /** What each check says. */
  verdicts: readonly ICheckVerdict[];
}

/** One component and its checks, looked at once a minute as the admin does, without a database. */
export class SignalWatch {
  /** Whether a draft or an incident is open; by itself one opens with a confirmed failure, and closes with the all-clear. */
  isIncidentOpen = false;

  /** Every minute that was looked at. */
  readonly minutes: IWatchedMinute[] = [];

  private readonly verdicts = new CheckVerdictService();

  private readonly states = new SignalStateService();

  /**
   * @param checks - the component's checks.
   * @param delayMs - how long after the start of a minute the admin looks.
   */
  constructor(
    private readonly checks: readonly IWatchingCheck[] = [
      { checkName: 'payments', fixedStatus: null },
    ],
    private readonly delayMs = 20_000,
  ) {}

  /** Looks once, at a minute, at the last feed of each location. */
  look(minute: number, feeds: readonly IStatusFeed[]): IWatchedMinute {
    const nowMs = recordingStartMs + minute * minuteMs + this.delayMs;
    const rule = { nowMs, confirmMs: 2 * minuteMs, clearMs: 5 * minuteMs };
    const verdicts = this.checks.map(({ checkName }) =>
      this.verdicts.judge(checkName, feeds, rule),
    );
    const { isIncidentOpen } = this;
    const previous = this.minutes.at(-1) ?? {
      ...{ state: SignalState.unknown, failingSince: null, passingSince: null },
    };
    const signal = this.states.resolveNext({ previous, verdicts, isIncidentOpen, rule });
    this.isIncidentOpen =
      signal.state === SignalState.failing ||
      (isIncidentOpen && signal.state !== SignalState.passing);
    const status = this.states.resolveStatus(this.checks, verdicts);
    const watched = { minute, ...signal, status, verdicts };
    this.minutes.push(watched);
    return watched;
  }

  /** Looks at every minute of a recording, one minute after the next, until some minutes after its end. */
  watch(
    recording: readonly IRecordedFeed[],
    lastMinute: number = recording.at(-1)?.minute ?? 0,
  ): this {
    for (let minute = 0; minute <= lastMinute; minute += 1) {
      const feed = recording.findLast((recorded) => recorded.minute <= minute)?.feed;
      this.look(minute, feed === undefined ? [] : [feed]);
    }
    return this;
  }

  /** @returns each state with the minute it began at, in their order. */
  listMoves(): Array<[minute: number, state: SignalState]> {
    return this.minutes
      .filter(({ state }, index) => state !== this.minutes[index - 1]?.state)
      .map(({ minute, state }) => [minute, state]);
  }
}
