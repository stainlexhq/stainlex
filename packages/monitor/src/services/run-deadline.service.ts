import type { IClock } from '@stainlex/writer-kit';

import {
  alertDeadlineReason,
  alertsEndBeforeLimitMs,
  channelTimeReserveMs,
  checksEndBeforeLimitMs,
} from '../constants/run-deadline.constant.js';
import { slackDefaultRetryAfterMs } from '../constants/slack-delivery.constant.js';
import type { IAlertEvent } from '../interfaces/i-alert-event.js';
import type { IDeliveryOutcome } from '../interfaces/i-delivery-outcome.js';
import type { IAlertChannel } from '../ports/alert-channel.port.js';
import type { ITimer } from '../ports/timer.port.js';

/**
 * Ends one run before its host kills it (F50, appendix 2 §G): the checks stop at one instant and the alerts at a later
 * one, so the run always has time left to alert and to write. The sum is in `run-deadline.constant.ts`.
 *
 * @remarks
 * One per run, built only when the host has a limit; a run on a person's machine has none.
 */
export class RunDeadlineService {
  private readonly checksEndAtMs: number;

  private readonly alertsEndAtMs: number;

  /**
   * @param clock - tells how much time is left.
   * @param timer - ends the work that is still going when the time is up.
   * @param startedAt - when the run started.
   * @param hostTimeLimitMs - how long the host lets the run take, in milliseconds.
   */
  constructor(
    private readonly clock: IClock,
    private readonly timer: ITimer,
    startedAt: Date,
    hostTimeLimitMs: number,
  ) {
    const limitAtMs = startedAt.getTime() + hostTimeLimitMs;
    this.checksEndAtMs = limitAtMs - checksEndBeforeLimitMs;
    this.alertsEndAtMs = limitAtMs - alertsEndBeforeLimitMs;
  }

  /**
   * Does a piece of a check's work while the run still has time for checks.
   *
   * @param work - the work, given a signal that aborts with `signal` or at the deadline.
   * @param signal - the run's own.
   * @returns what the work gave; `null` when the deadline came first, before the work started or while it was going.
   */
  settleCheckWork<T>(
    work: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T | null> {
    return this.settleBefore(this.checksEndAtMs, work, signal);
  }

  /**
   * Bounds a channel's deliveries. The channel may use all the time left for alerts but one try of each channel after
   * it, or its equal share where that is more.
   *
   * @param channel - the channel.
   * @param channelsLeft - how many channels are still to be served, this one included.
   * @returns the channel, whose event ends as not delivered when the time is up, and is retryable only while the wait
   *   before the retry still fits.
   */
  boundChannel(channel: IAlertChannel, channelsLeft: number): IAlertChannel {
    const nowMs = this.clock.now().getTime();
    const endsAtMs = Math.max(
      nowMs + (this.alertsEndAtMs - nowMs) / channelsLeft,
      this.alertsEndAtMs - (channelsLeft - 1) * channelTimeReserveMs,
    );
    return {
      kind: channel.kind,
      destination: channel.destination,
      planEvents: (scope) => channel.planEvents(scope),
      deliver: (event, signal) => this.deliverBefore(endsAtMs, channel, event, signal),
    };
  }

  /** Delivers one event before the channel's time is up. */
  private async deliverBefore(
    endsAtMs: number,
    channel: IAlertChannel,
    event: IAlertEvent,
    signal: AbortSignal,
  ): Promise<IDeliveryOutcome> {
    const isAttempted = this.clock.now().getTime() < endsAtMs;
    const outcome = await this.settleBefore(
      endsAtMs,
      (bounded) => channel.deliver(event, bounded),
      signal,
    );
    if (outcome === null) {
      return {
        isDelivered: false,
        isAttempted,
        isRetryable: false,
        retryAfterMs: null,
        httpStatus: null,
        reason: alertDeadlineReason,
      };
    }
    const retryAtMs =
      this.clock.now().getTime() + (outcome.retryAfterMs ?? slackDefaultRetryAfterMs);
    return { ...outcome, isRetryable: outcome.isRetryable && retryAtMs < endsAtMs };
  }

  /** The work's outcome, or `null` once `endsAtMs` has passed; the work is then aborted and no longer waited for. */
  private async settleBefore<T>(
    endsAtMs: number,
    work: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T | null> {
    const remainingMs = endsAtMs - this.clock.now().getTime();
    if (remainingMs <= 0) {
      return null;
    }
    const ended = new AbortController();
    try {
      return await Promise.race([
        work(AbortSignal.any([signal, ended.signal])),
        this.timer.wait(remainingMs, ended.signal).then(() => null),
      ]);
    } finally {
      ended.abort();
    }
  }
}
