import { describe, expect, it } from 'vitest';

import { createOffsetTimeWriter } from './offset-time.function.js';

describe('createOffsetTimeWriter (F50, task 1766)', () => {
  // The first is the example of raw 15 §9.2.
  it.each([
    ['America/Los_Angeles', '2026-12-23T08:26:25.544Z', '2026-12-23T00:26:25.544-08:00'],
    ['America/Los_Angeles', '2026-07-01T06:59:59.000Z', '2026-06-30T23:59:59.000-07:00'],
    ['Asia/Kolkata', '2026-12-31T18:30:00.007Z', '2027-01-01T00:00:00.007+05:30'],
    ['Etc/UTC', '2026-12-29T14:44:00.000Z', '2026-12-29T14:44:00.000+00:00'],
  ])('writes the time of %s with its offset', (timeZone, moment, text) => {
    expect(createOffsetTimeWriter(timeZone)(Date.parse(moment))).toBe(text);
  });
});
