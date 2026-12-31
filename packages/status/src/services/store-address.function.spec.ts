import { describe, expect, it } from 'vitest';

import { isStoreInside } from './store-address.function.js';

/** @returns whether two buckets of one name are one store, when they are opened at these two addresses. */
function isSameProvider(endpoint: string | undefined, other: string | undefined): boolean {
  const address = 's3://acme';
  return isStoreInside({ address, endpoint }, { address, endpoint: other }, '/work');
}

describe('isStoreInside (F50)', () => {
  it('knows a provider by the host of its address alone', () => {
    expect(isSameProvider('https://s3.example.com', 'HTTP://S3.example.com/any/path')).toBe(true);
    expect(isSameProvider('https://s3.example.com', 'https://s3.example.com///')).toBe(true);
    expect(isSameProvider('https://s3.example.com', 'https://r2.example.com')).toBe(false);
    expect(isSameProvider(undefined, 'https://s3.eu-west-2.amazonaws.com/')).toBe(true);
    expect(isSameProvider(undefined, '///')).toBe(true);
  });

  it('takes no longer for an address with many slashes', () => {
    const endpoint = `https://s3.example.com${'/'.repeat(100_000)}\n`;
    const startedAt = performance.now();

    expect(isSameProvider(endpoint, 'https://s3.example.com')).toBe(true);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
