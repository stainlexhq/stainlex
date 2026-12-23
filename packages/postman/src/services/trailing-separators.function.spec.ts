import { describe, expect, it } from 'vitest';

import { removeTrailingSeparators } from './trailing-separators.function.js';

describe('removeTrailingSeparators', () => {
  it('leaves a text with no trailing separator as it is', () => {
    expect(removeTrailingSeparators('https://api.getpostman.com', '/')).toBe(
      'https://api.getpostman.com',
    );
    expect(removeTrailingSeparators('', '/')).toBe('');
  });

  it('removes one trailing separator', () => {
    expect(removeTrailingSeparators('https://api.getpostman.com/', '/')).toBe(
      'https://api.getpostman.com',
    );
  });

  it('removes many trailing separators but keeps the inner ones', () => {
    expect(removeTrailingSeparators('a//b///', '/')).toBe('a//b');
  });

  it('returns an empty string for a text of only separators', () => {
    expect(removeTrailingSeparators('////', '/')).toBe('');
    expect(removeTrailingSeparators('\\/\\', '\\/')).toBe('');
  });

  it('removes a mix of backslashes and slashes for a path', () => {
    expect(removeTrailingSeparators('out\\sdk/\\/', '\\/')).toBe('out\\sdk');
    expect(removeTrailingSeparators('out\\sdk\\', '/')).toBe('out\\sdk\\');
  });

  it('finishes quickly on 100 000 separators followed by a character that is not one', () => {
    const text = `${'/'.repeat(100_000)}x`;
    const started = performance.now();
    expect(removeTrailingSeparators(text, '/')).toBe(text);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
