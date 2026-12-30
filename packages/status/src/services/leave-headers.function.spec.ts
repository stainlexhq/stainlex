import { describe, expect, it } from 'vitest';

import { toLeaveHeaders } from './leave-headers.function.js';

describe('toLeaveHeaders (F50, task 1787)', () => {
  it('builds the two headers of RFC 8058, with one HTTPS address', () => {
    expect(toLeaveHeaders('https://status-mail.example.net/', 'abc_-1')).toEqual({
      'List-Unsubscribe': '<https://status-mail.example.net/leave/abc_-1>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });
});
