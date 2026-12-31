import { describe, expect, it } from 'vitest';

import { parseStoreAddress } from './store-address.function.js';

describe('parseStoreAddress (F50)', () => {
  it.each([
    ['s3://acme', ''],
    ['s3://acme/', ''],
    ['s3://acme////', ''],
    ['s3://acme/status', 'status'],
    ['s3://acme/status/', 'status'],
    ['s3://acme/a//b///', 'a//b'],
  ])('reads the folder of %s', (address, prefix) => {
    expect(parseStoreAddress(address)).toEqual({ scheme: 's3', bucket: 'acme', prefix });
  });

  it('takes no longer for a folder with many slashes', () => {
    const prefix = `${'/'.repeat(100_000)}x`;
    const startedAt = performance.now();

    expect(parseStoreAddress(`gs://acme/${prefix}`)?.prefix).toBe(prefix);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
