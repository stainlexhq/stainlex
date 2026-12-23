import { describe, expect, it } from 'vitest';

import { isReleaseOnlyChange, releaseOnlyFiles } from './ci-change-scope.mjs';

const releaseBranch = 'release-please--branches--main--components--@stainlex/cli';

describe('isReleaseOnlyChange (the release PR fast path in ci.yml)', () => {
  it('is true for a release-please branch that changes only release files', () => {
    expect(isReleaseOnlyChange(releaseBranch, releaseOnlyFiles)).toBe(true);
    expect(isReleaseOnlyChange(releaseBranch, ['CHANGELOG.md'])).toBe(true);
  });

  it('is false when a release-please branch also changes any other file', () => {
    expect(isReleaseOnlyChange(releaseBranch, ['CHANGELOG.md', 'packages/core/src/index.ts'])).toBe(
      false,
    );
  });

  it('is false for any other branch, even with release files only', () => {
    expect(isReleaseOnlyChange('hotfix/0.1.4', ['CHANGELOG.md'])).toBe(false);
    expect(isReleaseOnlyChange('feature/release-please--x', ['CHANGELOG.md'])).toBe(false);
  });

  it('is false for an empty diff', () => {
    expect(isReleaseOnlyChange(releaseBranch, [])).toBe(false);
  });
});
