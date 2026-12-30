import { describe, expect, it } from 'vitest';

import { removeTrailingSlashes } from './trailing-slashes.function.js';

describe('removeTrailingSlashes (F50)', () => {
  it.each([
    ['https://example.com/status', 'https://example.com/status'],
    ['https://example.com/status/', 'https://example.com/status'],
    ['https://example.com/status///', 'https://example.com/status'],
    ['a//b', 'a//b'],
    ['folder\\', 'folder\\'],
    ['///', ''],
    ['', ''],
  ])('turns "%s" into "%s"', (address, expected) => {
    expect(removeTrailingSlashes(address)).toBe(expected);
  });

  it('takes no longer for a long run of slashes in the middle', () => {
    const address = `${'/'.repeat(100_000)}x`;
    const startedAt = performance.now();

    expect(removeTrailingSlashes(address)).toBe(address);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
