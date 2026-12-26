import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CodeRunPlaces } from '../../runtime/mcp-server/src/code-run-places.js';

/** The places in which the generated MCP server runs code, read from the template (F31, M9 task 751; R78). */

type LeavePlace = Awaited<ReturnType<CodeRunPlaces['take']>>;

/** What became of one wait, as soon as it is known. */
interface ITaken {
  /** `undefined` while it waits. */
  outcome?: 'place' | 'none';
  leave: () => void;
}

const waitMilliseconds = 10_000;

/** Asks for a place, and notes what comes of it. */
function take(
  places: CodeRunPlaces,
  caller?: string,
  signal = new AbortController().signal,
): ITaken {
  const taken: ITaken = { leave: () => undefined };
  void places.take(caller, signal).then((leave: LeavePlace) => {
    taken.outcome = leave === undefined ? 'none' : 'place';
    taken.leave = leave ?? taken.leave;
  });
  return taken;
}

const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
const readOutcomes = (all: readonly ITaken[]): ReadonlyArray<ITaken['outcome']> =>
  all.map(({ outcome }) => outcome);

describe('CodeRunPlaces', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the one client of stdio every place, then lets it wait its turn', async () => {
    const places = new CodeRunPlaces(2);
    const [first, second, third, fourth] = [take(places), take(places), take(places), take(places)];
    await settle();
    expect(readOutcomes([first, second, third, fourth])).toEqual([
      'place',
      'place',
      undefined,
      undefined,
    ]);

    first.leave();
    // A second time does nothing.
    first.leave();
    await settle();
    expect(readOutcomes([third, fourth])).toEqual(['place', undefined]);
  });

  it('ends a wait after a while, and at once when the call is cancelled', async () => {
    const places = new CodeRunPlaces(1);
    const running = take(places);
    const cancelled = new AbortController();
    const [slow, gone] = [take(places), take(places, undefined, cancelled.signal)];
    cancelled.abort();
    await settle();
    expect(readOutcomes([slow, gone])).toEqual([undefined, 'none']);

    await vi.advanceTimersByTimeAsync(waitMilliseconds);
    expect(slow.outcome).toBe('none');
    // Nobody who has left is given the place.
    running.leave();
    const next = take(places);
    await settle();
    expect(next.outcome).toBe('place');
    const already = take(places, undefined, cancelled.signal);
    await settle();
    expect(already.outcome).toBe('none');
  });

  it('never lets one HTTP caller have the last place, unless there is only one', async () => {
    const places = new CodeRunPlaces(3);
    const ofJane = [1, 2, 3, 4].map(() => take(places, 'jane'));
    const ofJohn = take(places, 'john');
    await settle();

    expect(readOutcomes(ofJane)).toEqual(['place', 'place', undefined, undefined]);
    expect(ofJohn.outcome).toBe('place');
    const single = take(new CodeRunPlaces(1), 'jane');
    await settle();
    expect(single.outcome).toBe('place');
  });

  it('gives a free place to the caller who has the fewest', async () => {
    const places = new CodeRunPlaces(3);
    const running = [take(places, 'jane'), take(places, 'jane'), take(places, 'mary')];
    const [ofJane, ofJohn] = [take(places, 'jane'), take(places, 'john')];
    await settle();
    expect(readOutcomes(running)).toEqual(['place', 'place', 'place']);

    running[0]?.leave();
    await settle();
    expect(readOutcomes([ofJane, ofJohn])).toEqual([undefined, 'place']);
  });

  it('lets four times as many wait, and makes room for a caller who has fewer waiting', async () => {
    const places = new CodeRunPlaces(1);
    take(places, 'jane');
    const ofJane = [1, 2, 3, 4, 5].map(() => take(places, 'jane'));
    await settle();
    const full = [undefined, undefined, undefined, undefined];
    expect(readOutcomes(ofJane)).toEqual([...full, 'none']);

    const ofJohn = [take(places, 'john'), take(places, 'john'), take(places, 'john')];
    await settle();
    // Two each, so the third of John finds no room.
    expect(readOutcomes(ofJane)).toEqual([undefined, undefined, 'none', 'none', 'none']);
    expect(readOutcomes(ofJohn)).toEqual([undefined, undefined, 'none']);
  });
});
