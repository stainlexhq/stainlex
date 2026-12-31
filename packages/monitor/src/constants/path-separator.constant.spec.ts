import { describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../test-support/thread-time.spec-support.js';
import { trimTrailingSeparators } from './path-separator.constant.js';

describe('trimTrailingSeparators', () => {
  it('drops every trailing / and \\', () => {
    expect(trimTrailingSeparators('out/site/')).toBe('out/site');
    expect(trimTrailingSeparators('out\\site\\\\')).toBe('out\\site');
    expect(trimTrailingSeparators('s3://bucket/prefix//')).toBe('s3://bucket/prefix');
  });

  it('keeps a value with no trailing separator, and inner separators', () => {
    expect(trimTrailingSeparators('out/site')).toBe('out/site');
    expect(trimTrailingSeparators('a//b')).toBe('a//b');
  });

  it('returns an empty string for separators only', () => {
    expect(trimTrailingSeparators('///')).toBe('');
    expect(trimTrailingSeparators('')).toBe('');
  });

  it('stays linear on a long run of separators followed by another character (CodeQL js/polynomial-redos)', () => {
    const input = `${'/'.repeat(200_000)}x`;
    const startedAt = readThreadTimeMs();
    expect(trimTrailingSeparators(input)).toBe(input);
    expect(readThreadTimeMs() - startedAt).toBeLessThan(100);
  });
});
