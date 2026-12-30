import { describe, expect, it } from 'vitest';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { toLinkedPageAddress } from './linked-page-address.function.js';

/** @returns the reason an address is refused; `undefined` when it is taken. */
function readRefusal(typed: string): ChangeRefusal | undefined {
  try {
    toLinkedPageAddress(typed);
    return undefined;
  } catch (error) {
    return error instanceof ChangeRefusedException ? error.refusal : undefined;
  }
}

describe('toLinkedPageAddress (F50, task 1851)', () => {
  it('brings what is typed to https and a host', () => {
    const wanted = 'https://status.example.com';
    for (const typed of [
      'status.example.com',
      ' STATUS.example.com ',
      'https://status.example.com/some/path?token=secret#top',
      'http://status.example.com',
      'HTTP://status.example.com/x',
      'https://status.example.com.',
      'status.example.com.',
    ]) {
      expect(toLinkedPageAddress(typed), typed).toBe(wanted);
    }
  });

  it('refuses what the guarded fetch would never call', () => {
    const refused = [
      ...['localhost', 'http://localhost:3000', 'app.localhost', '127.0.0.1', '2130706433'],
      ...['0x7f.0.0.1', 'https://[::1]', '[::ffff:7f00:1]', '10.0.0.1', 'intranet', 'com.'],
      ...['*.example.com', 'https://user:pass@status.example.com', 'status.example.com:8443'],
      ...['ftp://status.example.com', '', '   ', 'https://'],
    ];

    for (const typed of refused) {
      expect(readRefusal(typed), typed).toBe(ChangeRefusal.linkedAddressUnusable);
    }
  });
});
