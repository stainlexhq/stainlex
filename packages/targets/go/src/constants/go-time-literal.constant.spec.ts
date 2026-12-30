import { describe, expect, it } from 'vitest';

import { toGoTimeLiteral } from './go-time-literal.constant.js';

describe('toGoTimeLiteral', () => {
  it.each([
    ['2024-01-01T00:00:00Z', 'time.Date(2024, time.January, 1, 0, 0, 0, 0, time.UTC)'],
    ['2019-12-27', 'time.Date(2019, time.December, 27, 0, 0, 0, 0, time.UTC)'],
    [
      '2019-12-27T18:11:19.117Z',
      'time.Date(2019, time.December, 27, 18, 11, 19, 117000000, time.UTC)',
    ],
    ['2024-01-01T00:30:05+05:30', 'time.Date(2023, time.December, 31, 19, 0, 5, 0, time.UTC)'],
    ['2016-12-31T23:59:60Z', 'time.Date(2016, time.December, 31, 23, 59, 60, 0, time.UTC)'],
    ['2024-05-06T07:08:09', 'time.Date(2024, time.May, 6, 7, 8, 9, 0, time.UTC)'],
  ])('writes %s as one deterministic expression', (text, expected) => {
    expect(toGoTimeLiteral(text)).toBe(expected);
  });

  it.each(['tomorrow', '2024-13-01', '2024-01-01T25:00:00Z', ''])(
    'has no expression for %s, which is no date',
    (text) => {
      expect(toGoTimeLiteral(text)).toBeNull();
    },
  );
});
