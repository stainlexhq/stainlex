import { describe, expect, it } from 'vitest';

import { logLine, type LogLine } from './log-line.function.js';
import { toSafeText } from './safe-text.function.js';

describe('logLine (F50, task 1755)', () => {
  it('takes an address out of every value and keeps the rest', () => {
    const reason = "550 5.1.1 <anna.o'brien+x@mail.example.com>: no such user";

    expect(logLine`subscriber ${'k3x9'} after ${2} tries: ${reason}`).toBe(
      'subscriber k3x9 after 2 tries: 550 5.1.1 <[address]>: no such user',
    );
  });

  it('does not take a plain text for a line of the log', () => {
    const write = (line: LogLine): string => line;

    // @ts-expect-error -- an address is a string, and a string is no LogLine.
    write('anna@example.com');
    expect(write(logLine`done`)).toBe('done');
  });
});

describe('toSafeText (F50, task 1755)', () => {
  it.each([
    ['plain', 'to anna@example.com.', 'to [address].'],
    ['quoted', 'to "anna b"@example.com', 'to [address]'],
    ['encoded', 'unsubscribe?a=anna%40example.com&x=1', '[address]&x=1'],
    ['another alphabet', 'to ånna@exämple.com now', 'to [address] now'],
    ['an IP address for a domain', 'to anna@[192.0.2.1] now', 'to [address] now'],
    ['a webhook', 'post https://hooks.example.com/T0/B0/x failed', 'post [address] failed'],
    ['a login', 'smtp://anna:pw@mail.example.com:587 is down', '[address] is down'],
  ])('removes an address: %s', (_kind, text, expected) => {
    expect(toSafeText(text)).toBe(expected);
  });

  it('keeps what says which server could not be reached', () => {
    const text = 'connect ECONNREFUSED 192.0.2.7:587';

    expect(toSafeText(text)).toBe(text);
  });

  it('removes the secrets it is told, the longest first, and ignores an empty one', () => {
    expect(toSafeText('key-1234 and key', ['key', '', 'key-1234'])).toBe('[secret] and [secret]');
  });

  it('gives one line of at most 300 characters', () => {
    const text = toSafeText(`first\r\nsecond\u0000\u202e${'x'.repeat(400)}`);

    expect(text).toMatch(/^first second x+…$/);
    expect(Array.from(text)).toHaveLength(300);
  });

  it('stays quick on a long hostile text', () => {
    const startedAt = performance.now();
    for (const piece of ['a.', 'a', '"', 'a@', '%40', 'a://']) {
      toSafeText(piece.repeat(50_000));
    }

    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
