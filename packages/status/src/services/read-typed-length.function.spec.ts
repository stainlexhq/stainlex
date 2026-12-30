import { describe, expect, it } from 'vitest';
import { readTypedLength } from './read-typed-length.function.js';

describe('readTypedLength', () => {
  it.each([
    ['15 minutes', 15],
    ['30 min', 30],
    ['1 hour', 60],
    ['1h', 60],
    ['8 Hours', 480],
    ['1 day', 1440],
  ])('reads %j as %i minutes', (text, minutes) => {
    expect(readTypedLength(text, 'en')).toBe(minutes);
  });

  it.each([
    ['1 Stunde', 60],
    ['2 Stunden', 120],
    ['30 Minuten', 30],
    ['1 hour', 60],
  ])('reads %j for an admin whose language is German', (text, minutes) => {
    expect(readTypedLength(text, 'de')).toBe(minutes);
  });

  it.each(['60', '0 hours', '1.5 hours', 'an hour', '1 Stunde', '2 weeks', '-1 hour', ''])(
    'refuses %j',
    (text) => {
      expect(readTypedLength(text, 'en')).toBeNull();
    },
  );
});
