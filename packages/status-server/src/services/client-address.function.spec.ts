import { describe, expect, it } from 'vitest';

import { countForwardedAddresses, resolveClientAddress } from './client-address.function.js';

describe('resolveClientAddress (F50, task 1745)', () => {
  it('believes X-Forwarded-For for the trusted number of proxies only', () => {
    const forwardedFor = '203.0.113.66, 198.51.100.7, 192.0.2.10';

    expect(resolveClientAddress('10.0.0.2', forwardedFor, 0)).toBe('10.0.0.2');
    expect(resolveClientAddress('10.0.0.2', forwardedFor, 1)).toBe('192.0.2.10');
    expect(resolveClientAddress('10.0.0.2', forwardedFor, 2)).toBe('198.51.100.7');
    expect(resolveClientAddress('10.0.0.2', null, 1)).toBe('10.0.0.2');
  });

  it('takes the first entry when there are fewer entries than proxies', () => {
    expect(resolveClientAddress('10.0.0.2', '192.0.2.10', 3)).toBe('192.0.2.10');
  });

  it('counts the addresses that arrive', () => {
    const headers = [null, '192.0.2.10', '203.0.113.66, 192.0.2.10'];
    expect(headers.map(countForwardedAddresses)).toEqual([0, 1, 2]);
  });

  it('writes one address in one way, without a port', () => {
    expect(resolveClientAddress('::ffff:192.0.2.10', null, 0)).toBe('192.0.2.10');
    expect(resolveClientAddress('10.0.0.2', '192.0.2.10:4711', 1)).toBe('192.0.2.10');
    expect(resolveClientAddress('10.0.0.2', '[2001:DB8::1]:4711', 1)).toBe('2001:db8::1');
  });

  it('does not believe an entry that is no address', () => {
    for (const entry of ['', 'unknown', '192.0.2.10\nforged line', 'a'.repeat(400)]) {
      expect(resolveClientAddress('10.0.0.2', entry, 1)).toBe('10.0.0.2');
    }
  });
});
