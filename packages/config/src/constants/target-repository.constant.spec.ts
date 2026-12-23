import { describe, expect, it } from 'vitest';

import {
  findTargetsNamingRepository,
  resolveProductionRepo,
} from './target-repository.constant.js';

describe('findTargetsNamingRepository', () => {
  it('matches owner/repo ignoring case and the #branch, in ordinal order of the names', () => {
    const targets = {
      typescript: { production_repo: 'Acme/Sdk#next' },
      python: { production_repo: 'acme/sdk' },
      go: { production_repo: 'acme/other' },
      java: {},
    };

    expect(findTargetsNamingRepository(targets, 'acme/SDK', undefined)).toEqual([
      'python',
      'typescript',
    ]);
  });

  it('returns nothing when no target names the repository, or the section is absent', () => {
    const targets = { go: { production_repo: 'acme/x' } };

    expect(findTargetsNamingRepository(targets, 'acme/sdk', undefined)).toEqual([]);
    expect(findTargetsNamingRepository(undefined, 'acme/sdk', undefined)).toEqual([]);
    expect(findTargetsNamingRepository({ go: { production_repo: '#main' } }, '', 'acme')).toEqual(
      [],
    );
  });

  it('names a bare production_repo under github_org, as every reader resolves it (F37, ruling R36)', () => {
    const targets = {
      go: { production_repo: 'acme-go#main' },
      python: { production_repo: 'other/p' },
    };

    expect(findTargetsNamingRepository(targets, 'acme/acme-go', 'acme')).toEqual(['go']);
    expect(findTargetsNamingRepository(targets, 'acme/acme-go', undefined)).toEqual([]);
  });
});

describe('resolveProductionRepo', () => {
  it('keeps a production_repo that names its organisation, and one that is unset', () => {
    expect(resolveProductionRepo('o/r#next', 'acme')).toBe('o/r#next');
    expect(resolveProductionRepo(undefined, 'acme')).toBeUndefined();
    expect(resolveProductionRepo(null, 'acme')).toBeNull();
  });

  it('files a bare repo, with its #branch, under github_org', () => {
    expect(resolveProductionRepo('acme-go', 'acme')).toBe('acme/acme-go');
    expect(resolveProductionRepo('acme-go#next', 'acme')).toBe('acme/acme-go#next');
  });

  it('derives nothing from github_org alone, and treats an empty github_org as unset', () => {
    expect(resolveProductionRepo(undefined, 'acme')).toBeUndefined();
    expect(resolveProductionRepo('acme-go', undefined)).toBe('acme-go');
    expect(resolveProductionRepo('acme-go', '')).toBe('acme-go');
  });
});
