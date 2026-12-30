import type { IMonotonicClock } from '@stainlex/conformance';
import type { IClock } from '@stainlex/writer-kit';

import { partialWriteIntervalMs } from '../constants/partial-run-write.constant.js';
import type { ITimer } from '../ports/timer.port.js';

/**
 * A clock a spec moves by hand: both `IClock` (the instant) and `IMonotonicClock` (the latency reading), so one
 * `advance` moves both and a `FakeTimer` can drive it.
 */
export class FakeClock implements IClock, IMonotonicClock {
  private elapsedMs = 0;

  /**
   * @param startInstant - the instant `now()` reports before any `advance`.
   */
  constructor(private readonly startInstant: Date = new Date('2026-01-01T00:00:00.000Z')) {}

  /** @returns the start instant plus everything advanced. */
  now(): Date {
    return new Date(this.startInstant.getTime() + this.elapsedMs);
  }

  /** @returns the milliseconds advanced so far. */
  nowMs(): number {
    return this.elapsedMs;
  }

  /**
   * Moves time forward.
   *
   * @param durationMs - how far, in milliseconds.
   */
  advance(durationMs: number): void {
    this.elapsedMs += durationMs;
  }
}

/**
 * A timer that never sleeps: each `wait` advances its {@link FakeClock} by the duration and returns, so a spec
 * runs a daemon or a retry loop in no real time.
 */
export class FakeTimer implements ITimer {
  private readonly background = new HoldingTimer();

  /** Every duration waited, in order. */
  readonly waits: number[] = [];

  /**
   * @param clock - the clock advanced by each wait.
   */
  constructor(private readonly clock: FakeClock) {}

  /**
   * Advances the clock by `durationMs`, unless `signal` has already aborted, as the real timer returns early. The wait
   * between two partial writes runs beside the checks and would pass over and over while they work, so it holds until
   * the checks have ended: a run on this timer makes no partial write.
   *
   * @param durationMs - how long to wait, in milliseconds.
   * @param signal - ends the wait early.
   * @returns once the clock has advanced.
   */
  wait(durationMs: number, signal: AbortSignal): Promise<void> {
    if (durationMs === partialWriteIntervalMs) {
      return this.background.wait(durationMs, signal);
    }
    if (!signal.aborted) {
      this.waits.push(durationMs);
      this.clock.advance(durationMs);
    }
    return Promise.resolve();
  }
}

/**
 * A timer whose waits end only when their signal aborts: a bound raced against work that answers never fires, so a
 * spec sees the work's own outcome.
 */
export class HoldingTimer implements ITimer {
  /**
   * @param _durationMs - ignored: the wait lasts until `signal` aborts.
   * @param signal - ends the wait.
   * @returns once `signal` has aborted.
   */
  wait(_durationMs: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }
}

/** The longest wait before a retry; a longer one bounds the run and is never reached. */
const longestRetryWaitMs = 60_000;

/**
 * A timer for a run with a deadline: a wait before a retry passes at once, as {@link FakeTimer}'s does, and a longer
 * one, which is the run's deadline, holds until its signal aborts.
 */
export class RetryOnlyTimer extends FakeTimer {
  private readonly holding = new HoldingTimer();

  /**
   * @param durationMs - how long to wait, in milliseconds.
   * @param signal - ends the wait early.
   * @returns at once for a retry's wait, else once `signal` has aborted.
   */
  override wait(durationMs: number, signal: AbortSignal): Promise<void> {
    return durationMs > longestRetryWaitMs
      ? this.holding.wait(durationMs, signal)
      : super.wait(durationMs, signal);
  }
}
