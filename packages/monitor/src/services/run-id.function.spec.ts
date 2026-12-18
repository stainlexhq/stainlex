import type { IRandom } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { createRunId } from './run-id.function.js';

/** A random source that counts up, so two draws differ and a spec repeats exactly. */
class CountingRandom implements IRandom {
  private next = 0;

  nextFloat(): number {
    this.next += 1;
    return (this.next % 32) / 32;
  }
}

describe('createRunId', () => {
  it('gives two runs sortable distinct ids under a fake clock', () => {
    const clock = new FakeClock();
    const random = new CountingRandom();
    const first = createRunId(clock.now(), random);
    clock.advance(1);
    const second = createRunId(clock.now(), random);
    clock.advance(86_400_000);
    const third = createRunId(clock.now(), random);
    expect(new Set([first, second, third]).size).toBe(3);
    expect([third, first, second].sort()).toEqual([first, second, third]);
    expect(first).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/u);
  });

  it('gives the same id for the same instant and draws', () => {
    expect(createRunId(new FakeClock().now(), new CountingRandom())).toBe(
      createRunId(new FakeClock().now(), new CountingRandom()),
    );
  });
});
