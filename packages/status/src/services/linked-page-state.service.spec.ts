import { describe, expect, it } from 'vitest';

import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ILinkedPageRead } from '../interfaces/i-linked-page-read.js';
import { SettableClock } from '../test-support/status-store-fixture.spec-support.js';
import { LinkedPageStateService } from './linked-page-state.service.js';

const minuteMs = 60_000;
const readAt = Date.UTC(2026, 11, 30, 10, 0);

/** What the reads found: well, first read three minutes before `readAt`, last good at `readAt`. */
const goodRead: ILinkedPageRead = {
  ...{ linkedPageId: 'line', state: LinkedPageState.degraded, stateSince: readAt - 3 * minuteMs },
  ...{ readAt, triedAt: readAt, retryAt: null, problem: null, isLiveFileThere: null },
  ...{ entityTag: null, isTold: 0 },
};

describe('LinkedPageStateService (F50, task 1853)', () => {
  it('is unknown after five minutes without a good read', () => {
    const clock = new SettableClock();
    const states = new LinkedPageStateService(clock);

    clock.nowMs = readAt + 5 * minuteMs - 1;
    expect(states.resolve(true, goodRead)).toEqual({
      state: LinkedPageState.degraded,
      sinceMs: readAt - 3 * minuteMs,
      stateBefore: null,
    });
    clock.nowMs = readAt + 5 * minuteMs;
    expect(states.resolve(true, goodRead)).toEqual({
      state: LinkedPageState.unknown,
      sinceMs: readAt,
      stateBefore: LinkedPageState.degraded,
    });
    // A try that failed after the good read changes nothing: only a good read counts.
    const failed = { ...goodRead, triedAt: readAt + 4 * minuteMs, problem: 'no answer' };
    clock.nowMs = readAt + 6 * minuteMs;
    expect(states.resolve(true, failed).state).toBe(LinkedPageState.unknown);
    const neverRead = { ...goodRead, state: null, stateSince: null, readAt: null };
    expect(states.resolve(true, neverRead)).toEqual({
      state: LinkedPageState.unknown,
      sinceMs: null,
      stateBefore: null,
    });
    expect(states.resolve(true, undefined).state).toBe(LinkedPageState.unknown);
    expect(states.resolve(false, goodRead)).toEqual({
      state: null,
      sinceMs: null,
      stateBefore: null,
    });
  });

  it('takes a read from the future for no proof', () => {
    const clock = new SettableClock();
    const states = new LinkedPageStateService(clock);
    clock.nowMs = readAt - minuteMs;
    expect(states.resolve(true, goodRead).state).toBe(LinkedPageState.degraded);

    clock.nowMs = readAt - minuteMs - 1;
    expect(states.resolve(true, goodRead).state).toBe(LinkedPageState.unknown);
  });
});
