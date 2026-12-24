import { describe, expect, it } from 'vitest';

import { defaultReleaseBranch, resolveReleaseBranch } from './release-branch.constant.js';

describe('resolveReleaseBranch (F38)', () => {
  it('takes targets.<t>.publish.release.branch first, even when production_repo names a #branch', () => {
    const targets = {
      go: { production_repo: 'acme/acme-go#release', publish: { release: { branch: 'stable' } } },
    };
    expect(resolveReleaseBranch(targets, 'go', undefined)).toBe('stable');
  });

  it('takes the key with no #branch: develop, not main', () => {
    const targets = {
      typescript: {
        production_repo: 'acme/acme-node',
        publish: { release: { branch: 'develop' } },
      },
    };
    expect(resolveReleaseBranch(targets, 'typescript', undefined)).toBe('develop');
  });

  it("falls back to production_repo's #branch", () => {
    expect(
      resolveReleaseBranch({ python: { production_repo: 'acme/py#release' } }, 'python', undefined),
    ).toBe('release');
  });

  it('falls back to main for no #branch, an empty #branch, no production_repo and no target block', () => {
    expect(
      resolveReleaseBranch({ python: { production_repo: 'acme/py' } }, 'python', undefined),
    ).toBe('main');
    expect(
      resolveReleaseBranch({ python: { production_repo: 'acme/py#' } }, 'python', undefined),
    ).toBe('main');
    expect(resolveReleaseBranch({ python: { production_repo: null } }, 'python', undefined)).toBe(
      'main',
    );
    expect(resolveReleaseBranch({}, 'go', undefined)).toBe(defaultReleaseBranch);
    expect(resolveReleaseBranch(undefined, 'go', undefined)).toBe('main');
  });

  it('files a bare repo#branch under github_org, so it names a branch only when an organisation files it', () => {
    const targets = { python: { production_repo: 'py#release' } };
    expect(resolveReleaseBranch(targets, 'python', 'acme')).toBe('release');
    expect(resolveReleaseBranch(targets, 'python', undefined)).toBe('main');
  });

  it('gives main when production_repo names no repository, whatever follows its #', () => {
    expect(resolveReleaseBranch({ go: { production_repo: 'a b/c#dev' } }, 'go', 'acme')).toBe(
      'main',
    );
    expect(resolveReleaseBranch({ go: { production_repo: '../x#dev' } }, 'go', undefined)).toBe(
      'main',
    );
    expect(resolveReleaseBranch({ go: { production_repo: '#dev' } }, 'go', undefined)).toBe('main');
  });
});
