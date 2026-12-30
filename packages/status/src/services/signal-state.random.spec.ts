import type { IStatusFeed } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { SignalState } from '../enums/signal-state.enum.js';
import {
  FeedRecorder,
  recordingStartMs,
  type RunLetter,
} from '../test-support/recorded-feeds.spec-support.js';
import { SignalWatch } from '../test-support/signal-watch.spec-support.js';

const minuteMs = 60_000;
const lookDelayMs = 20_000;
const sequenceLength = 90;

/** A run as it was, with nothing left out: what the feed only sums up. */
interface IRun {
  atMs: number;
  letter: RunLetter;
}

/** What the slow model finds out about one location. */
interface IModelVote {
  isFailing: boolean;
  isConfirmed: boolean;
  /** When the first failure was that is not over yet. */
  failingSince: number;
  /** When the first of the passes since the last failure was; `null` without a failure before them. */
  passingSince: number | null;
  passTimes: number[];
}

/** What the slow model remembers from one minute to the next. */
interface IModelMemory {
  state: SignalState;
  passingSince: number | null;
}

/** Gives whole numbers below a bound, the same ones for the same seed (a linear congruential generator). */
function createDice(seed: number): (bound: number) => number {
  let state = seed;
  return (bound) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % bound;
  };
}

/** Builds the runs of one location, one letter a minute: stretches of health, failure, flapping, trouble and silence. */
function buildLetters(roll: (bound: number) => number, isCutOffPossible: boolean): string {
  const stretches = [
    (length: number): string => 'p'.repeat(length + 4),
    (length: number): string => 'f'.repeat(length),
    (length: number): string => 's'.repeat(1 + (length % 4)),
    (length: number): string => 'fp'.repeat(length),
    (length: number): string => 'ppf'.repeat(1 + (length % 5)),
    (length: number): string => 'k'.repeat(1 + (length % 3)),
    (length: number): string =>
      isCutOffPossible ? 'n'.repeat(1 + (length % 6)) : ' '.repeat(length),
  ];
  let letters = 'p';
  while (letters.length < 2 * sequenceLength) {
    letters += stretches[roll(stretches.length)]?.(1 + roll(12)) ?? '';
  }
  // The feed has ten letters: after ten runs that say nothing, nobody can know what was before them.
  return letters.replace(/([kn]{8})[kn]+/g, '$1').slice(0, sequenceLength);
}

/** Judges a location from every run it ever made, one after the other. */
function judgeByHand(runs: readonly IRun[], nowMs: number): IModelVote | null {
  const newest = runs.at(-1);
  const lastRun = runs.findLast(({ letter }) => letter !== 'n');
  const isSilent =
    newest === undefined || lastRun === undefined || nowMs - lastRun.atMs > 5 * minuteMs;
  if (isSilent || lastRun.letter === 'k') return null;
  const window = new Set(runs.slice(-10));
  let trouble: IRun[] = [];
  let passTimes: number[] = [];
  let hasFailed = false;
  let hasLongRow = false;
  let row: IRun[] = [];
  const forgetWhenClear = (untilMs: number): void => {
    const [firstPass] = passTimes;
    const isClear =
      firstPass !== undefined && passTimes.length >= 2 && untilMs - firstPass >= 5 * minuteMs;
    if (isClear) trouble = [];
    if (isClear) hasLongRow = false;
  };
  for (const run of runs.filter(({ letter }) => 'pfs'.includes(letter))) {
    if (run.letter === 'p') {
      passTimes.push(run.atMs);
      // The feed does not tell when the last failure of a row was that is over, only how many there were.
      hasLongRow ||= row.length > 2;
      row = [];
      continue;
    }
    forgetWhenClear(run.atMs);
    passTimes = [];
    hasFailed = true;
    trouble.push(run);
    row.push(run);
  }
  const rowMs = (row.at(-1)?.atMs ?? 0) - (row[0]?.atMs ?? 0);
  forgetWhenClear(nowMs);
  return {
    isFailing: passTimes.length === 0,
    isConfirmed:
      hasLongRow || rowMs >= 2 * minuteMs || trouble.filter((run) => window.has(run)).length >= 4,
    failingSince: trouble[0]?.atMs ?? 0,
    passingSince: hasFailed ? (passTimes[0] ?? null) : null,
    passTimes,
  };
}

/** Waits for five minutes and two passes since a moment. */
function waitForClear(vote: IModelVote, sinceMs: number, nowMs: number): IModelMemory {
  const passCount = vote.passTimes.filter((atMs) => atMs >= sinceMs).length;
  const isClear = nowMs - sinceMs >= 5 * minuteMs && passCount >= 2;
  return { state: isClear ? SignalState.passing : SignalState.clearing, passingSince: sinceMs };
}

/** Moves the state of a check that passes now. */
function moveOnPass(
  { state, passingSince }: IModelMemory,
  vote: IModelVote,
  isIncidentOpen: boolean,
  nowMs: number,
): IModelMemory {
  if (state === SignalState.failing || state === SignalState.clearing) {
    return waitForClear(vote, Math.max(vote.passingSince ?? 0, passingSince ?? 0), nowMs);
  }
  if (state === SignalState.unknown) {
    return isIncidentOpen
      ? waitForClear(vote, nowMs, nowMs)
      : { state: SignalState.passing, passingSince: nowMs };
  }
  if (vote.isConfirmed && vote.failingSince > (passingSince ?? 0)) {
    return { state: SignalState.failing, passingSince: null };
  }
  return state === SignalState.suspect && isIncidentOpen
    ? waitForClear(vote, vote.passingSince ?? nowMs, nowMs)
    : { state: SignalState.passing, passingSince };
}

/** Moves the state by the table of appendix 2 §I, for a check at one location. */
function moveByHand(
  memory: IModelMemory,
  vote: IModelVote | null,
  isIncidentOpen: boolean,
  nowMs: number,
): IModelMemory {
  if (vote === null) return { state: SignalState.unknown, passingSince: null };
  if (!vote.isFailing) return moveOnPass(memory, vote, isIncidentOpen, nowMs);
  const isKnownToFail =
    vote.isConfirmed || [SignalState.failing, SignalState.clearing].includes(memory.state);
  return { state: isKnownToFail ? SignalState.failing : SignalState.suspect, passingSince: null };
}

/** Watches one sequence with the rules and with the model, and gives the states of both, one letter a minute. */
function compare(letters: string): { rules: string; model: string } {
  const recorder = new FeedRecorder();
  const watch = new SignalWatch(undefined, lookDelayMs);
  const runs: IRun[] = [];
  const modelStates: SignalState[] = [];
  let feed: IStatusFeed | null = null;
  let memory: IModelMemory = { state: SignalState.unknown, passingSince: null };
  [...letters].forEach((character, minute) => {
    const atMs = recordingStartMs + minute * minuteMs;
    if (character !== ' ') {
      const letter = character as RunLetter;
      runs.push({ atMs, letter });
      feed = recorder.run(atMs, { payments: letter });
    }
    const nowMs = atMs + lookDelayMs;
    memory = moveByHand(memory, judgeByHand(runs, nowMs), watch.isIncidentOpen, nowMs);
    modelStates.push(memory.state);
    watch.look(minute, feed === null ? [] : [feed]);
  });
  const toText = (states: readonly SignalState[]): string => states.join(' ');
  return { rules: toText(watch.minutes.map(({ state }) => state)), model: toText(modelStates) };
}

/** Watches one check at several locations, each with its own letters, and gives the state of each minute. */
function watchTogether(locations: readonly string[], minFailingLocations: number): SignalState[] {
  const recorders = locations.map(
    (_letters, index) =>
      new FeedRecorder({ location: `place-${String(index)}`, minFailingLocations }),
  );
  const watch = new SignalWatch(undefined, lookDelayMs);
  const feeds: IStatusFeed[] = [];
  for (let minute = 0; minute < sequenceLength; minute += 1) {
    recorders.forEach((recorder, index) => {
      const letter = locations[index]?.[minute] ?? ' ';
      if (letter === ' ') return;
      const atMs = recordingStartMs + minute * minuteMs;
      feeds[index] = recorder.run(atMs, { payments: letter as RunLetter });
    });
    watch.look(minute, feeds);
  }
  return watch.minutes.map(({ state }) => state);
}

describe('SignalStateService with made-up runs (F50, task 1763)', () => {
  it.each([true, false])('agrees with a slow model that keeps every run', (isCutOffPossible) => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400; seed += 1) {
      const letters = buildLetters(createDice(seed), isCutOffPossible);
      const { rules, model } = compare(letters);
      expect(rules, `seed ${String(seed)}: ${letters}`).toBe(model);
      rules.split(' ').forEach((state) => seen.add(state));
    }
    expect(seen.size).toBe(Object.values(SignalState).length);
  });

  it('says the same for locations that agree as for one', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const letters = buildLetters(createDice(seed), false);
      const states = watchTogether([letters, letters, letters], 1 + (seed % 3));
      expect(states.join(' '), letters).toBe(compare(letters).rules);
    }
  });

  it('ends a failure only after five minutes in which too few locations failed', () => {
    let endCount = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const roll = createDice(seed);
      const letters = [1, 2, 3].map(() => buildLetters(roll, false).replaceAll(/[k ]/g, 'p'));
      const states = watchTogether(letters, 2);
      states.forEach((state, minute) => {
        if (state !== SignalState.passing || states[minute - 1] !== SignalState.clearing) return;
        endCount += 1;
        const failingCounts = [0, 1, 2, 3, 4, 5].map(
          (ago) => letters.filter((text) => 'fs'.includes(text[minute - ago] ?? 'p')).length,
        );
        expect(Math.max(...failingCounts), `seed ${String(seed)}, ${String(minute)}`).toBeLessThan(
          2,
        );
      });
    }
    expect(endCount).toBeGreaterThan(100);
  });
});
