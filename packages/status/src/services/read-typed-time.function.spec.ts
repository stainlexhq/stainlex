import { describe, expect, it } from 'vitest';
import { readTypedTime } from './read-typed-time.function.js';

describe('readTypedTime', () => {
  it.each([
    ['22:00', '22:00'],
    ['22.00', '22:00'],
    ['2200', '22:00'],
    ['9:30', '09:30'],
    ['10 pm', '22:00'],
    ['10:30pm', '22:30'],
    ['  10   PM ', '22:00'],
    ['12 am', '00:00'],
    ['12 pm', '12:00'],
    ['0:00', '00:00'],
    ['23:59', '23:59'],
  ])('reads %j as %s', (text, time) => {
    expect(readTypedTime(text)).toBe(time);
  });

  it.each([
    '22',
    '24:00',
    '2400',
    'noon',
    'midnight',
    '25:00',
    '22:60',
    '930',
    '9:5',
    '13 pm',
    '0 am',
    '22:00:00',
    '-9:30',
    '',
  ])('refuses %j', (text) => {
    expect(readTypedTime(text)).toBeNull();
  });
});
