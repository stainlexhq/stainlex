import { describe, expect, it } from 'vitest';

import { resolveNextSerial } from './resolve-next-serial.function.js';

const nowMs = Date.UTC(2026, 11, 29, 14, 44, 0, 999);
const nowSeconds = Date.UTC(2026, 11, 29, 14, 44) / 1000;

describe('resolveNextSerial (F50, task 1735)', () => {
  it('gives the time in whole seconds when nothing higher is known', () => {
    expect(resolveNextSerial(0, nowMs)).toBe(nowSeconds);
    expect(resolveNextSerial(nowSeconds - 1, nowMs)).toBe(nowSeconds);
  });

  it('gives one writer different numbers within one second', () => {
    expect(resolveNextSerial(nowSeconds, nowMs)).toBe(nowSeconds + 1);
  });

  it('never goes back when the clock was set back', () => {
    expect(resolveNextSerial(nowSeconds, nowMs - 3_600_000)).toBe(nowSeconds + 1);
  });
});
