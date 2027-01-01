import { StatusMailVerdict } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { resolveSmtpVerdict } from './smtp-verdict.function.js';

/** @returns what follows from a refusal of the reader, in these words. */
function resolveRefusal(response: string): StatusMailVerdict {
  const failure = Object.assign(new Error('refused'), { response, command: 'RCPT TO' });
  return resolveSmtpVerdict(failure, 'anna@corp.example', false);
}

describe('resolveSmtpVerdict (F50, task 1796)', () => {
  it.each([
    ['one long word', 'a'.repeat(300_000)],
    ['one long name of a host', 'a-'.repeat(150_000)],
    ['brackets that never end', '<'.repeat(300_000)],
    ['many short words', 'one two '.repeat(40_000)],
  ])('reads a very long reply without holding up the queue: %s', (_case, filler) => {
    const startedAt = performance.now();

    expect(resolveRefusal(`550 User unknown ${filler}`)).toBe(StatusMailVerdict.never);
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });

  it('does not take half an address at the cut for a limit', () => {
    const start = '550 User unknown '.padEnd(1995, '. ');

    expect(resolveRefusal(`${start}daily@corp.example`)).toBe(StatusMailVerdict.never);
  });
});
