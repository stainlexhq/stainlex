import { describe, expect, it } from 'vitest';

import { toCookiePattern } from './cookie-pattern.function.js';

describe('toCookiePattern', () => {
  const pattern = toCookiePattern('__Host-session', String.raw`\w+`);

  it.each(['__Host-session=mine', 'a=b; __Host-session=mine', 'a=b;__Host-session=mine; c=d'])(
    'finds the cookie in %j',
    (header) => {
      expect(pattern.exec(header)?.[1]).toBe('mine');
    },
  );

  it.each([
    ...[
      'a=b; \u00A0__Host-session=other',
      'a=b;\t__Host-session=other',
      '\u00A0__Host-session=other',
    ],
    ...['a=b; x__Host-session=other', '__Host-session=oth er'],
  ])('leaves out a name that only looks like it, in %j', (header) => {
    expect(pattern.exec(header)).toBeNull();
  });
});
