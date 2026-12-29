import { describe, expect, it } from 'vitest';

import { createStatusId } from './status-id.function.js';

describe('createStatusId (F50, task 1723)', () => {
  it('makes 12 lower-case letters and digits from the random source', () => {
    const numbers = [0, 0.5, 0.999_999, 0.25];
    const random = { nextFloat: (): number => numbers.shift() ?? 0 };

    expect(createStatusId(random)).toBe('as9jaaaaaaaa');
  });
});
