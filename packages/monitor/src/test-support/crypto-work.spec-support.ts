import { setImmediate as nextTurn } from 'node:timers/promises';

import { vi } from 'vitest';

const { subtle } = globalThis.crypto;

/** Every Web Crypto call of the spec. They still do their work: they are only watched. */
const calls = [vi.spyOn(subtle, 'digest'), vi.spyOn(subtle, 'importKey'), vi.spyOn(subtle, 'sign')];

/** @returns whether a call has not answered yet. */
function isCryptoUnderWay(): boolean {
  return calls.some(({ mock }) => mock.settledResults.some(({ type }) => type === 'incomplete'));
}

/**
 * Lets the work of a spec go on until it waits for the fake timers, or for nothing. A spec calls it before each step of
 * its time.
 *
 * @remarks
 * Web Crypto works on other threads, so how many turns of the loop a hash or a signature takes depends on the machine.
 * A spec that moves its time on meanwhile lets a busy machine use up a time limit that the code under test never waited
 * for.
 *
 * @param quietTurns - how many turns in a row must pass with no Web Crypto call under way.
 */
export async function letWorkGoOn(quietTurns = 1): Promise<void> {
  for (let quiet = 0; quiet < quietTurns;) {
    await nextTurn();
    quiet = isCryptoUnderWay() ? 0 : quiet + 1;
  }
  // What has answered need not be looked at again.
  calls.forEach((call) => call.mockClear());
}
