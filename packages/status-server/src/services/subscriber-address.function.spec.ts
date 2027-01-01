import { describe, expect, it } from 'vitest';

import { toCountedMailbox, toSubscriberAddress } from './subscriber-address.function.js';

describe('toSubscriberAddress (F50, task 1786)', () => {
  it.each([
    [' Ada.Lovelace+status@Example.COM ', 'ada.lovelace+status@example.com'],
    ["o'neil@example.com", "o'neil@example.com"],
    ['ada@bücher.example', 'ada@xn--bcher-kva.example'],
  ])('gives %s one spelling', (typed, address) => {
    expect(toSubscriberAddress(typed)).toBe(address);
  });

  it.each([
    ...['', 'ada', '@example.com', 'ada@', 'ada@@example.com', 'a@b@example.com'],
    ...['one@example.com,two@example.com', 'Ada <ada@example.com>', '"a b"@example.com'],
    ...[
      'ada@example.com\r\nBcc: two@example.com',
      'ada\u0000@example.com',
      'a\u202Eda@example.com',
    ],
    // The Kelvin sign is a k in lower case, so it would be somebody else.
    ...['\u212Aelvin@example.com', 'äda@example.com'],
    ...['ada@localhost', 'ada@127.0.0.1', 'ada@[127.0.0.1]', 'ada@0x7f.1', 'ada@example.com:25'],
    ...['ada@example.com/x', 'ada@-example.com', 'ada@example..com', '.ada@example.com'],
    ...['a..b@example.com', `${'a'.repeat(65)}@example.com`, `a@${'b.'.repeat(130)}example`],
  ])('refuses %j', (typed) => {
    expect(toSubscriberAddress(typed)).toBeNull();
  });
});

describe('toCountedMailbox', () => {
  it.each([
    ['ada+work@example.com', 'ada@example.com'],
    ['ada+a+b@example.com', 'ada@example.com'],
    ['ada@example.com', 'ada@example.com'],
    ['+ada@example.com', '+ada@example.com'],
  ])('counts %s as %s', (address, mailbox) => {
    expect(toCountedMailbox(address)).toBe(mailbox);
  });
});
