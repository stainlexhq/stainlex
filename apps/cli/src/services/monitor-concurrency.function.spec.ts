import { InvalidArgumentError } from 'commander';
import { describe, expect, it } from 'vitest';

import { parseMonitorConcurrency } from './monitor-concurrency.function.js';

describe('parseMonitorConcurrency (F50 task 1701)', () => {
  it('refuses a concurrency below 1', () => {
    for (const text of ['0', '-1', '1.5', 'many', '']) {
      expect(() => parseMonitorConcurrency(text), text).toThrow(InvalidArgumentError);
    }
  });

  it('reads a whole number from 1', () => {
    expect(parseMonitorConcurrency('1')).toBe(1);
    expect(parseMonitorConcurrency('16')).toBe(16);
  });
});
