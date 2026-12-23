import { describe, expect, it } from 'vitest';

import {
  findTargetsNamingRepository,
  productionRepoPattern,
  resolveProductionRepo,
  resolveRepositorySlug,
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
    expect(resolveProductionRepo(null, 'acme')).toBeUndefined();
  });

  it('files a bare repo, with its #branch, under github_org', () => {
    expect(resolveProductionRepo('acme-go', 'acme')).toBe('acme/acme-go');
    expect(resolveProductionRepo('acme-go#next', 'acme')).toBe('acme/acme-go#next');
  });

  it('derives nothing from github_org alone, and treats an empty github_org as unset', () => {
    expect(resolveProductionRepo(undefined, 'acme')).toBeUndefined();
    expect(resolveProductionRepo('acme-go', '')).toBeUndefined();
  });

  it('resolves no repository from a bare repo no organisation files, or from a value that is not org/repo (R44)', () => {
    expect(resolveProductionRepo('honcho-python-core', undefined)).toBeUndefined();
    expect(resolveProductionRepo('honcho-python-core#next', undefined)).toBeUndefined();
    expect(resolveProductionRepo('a/b/c', 'acme')).toBeUndefined();
    expect(resolveProductionRepo('', 'acme')).toBeUndefined();
  });
});

describe('resolveRepositorySlug', () => {
  it('reads org/repo without its #branch, and none from a value that names no repository (R44)', () => {
    expect(resolveRepositorySlug('acme/sdk#next')).toBe('acme/sdk');
    expect(resolveRepositorySlug('acme/sdk')).toBe('acme/sdk');
    expect(resolveRepositorySlug('honcho-python-core')).toBeNull();
    expect(resolveRepositorySlug('a/b/c')).toBeNull();
    expect(resolveRepositorySlug(undefined)).toBeNull();
    expect(resolveRepositorySlug(null)).toBeNull();
  });

  it("accepts only GitHub's owner/name characters, with one / between them (R45)", () => {
    for (const named of ['acme/acme-go', 'acme/acme.py_v2', 'acme/acme-go#next']) {
      expect(resolveProductionRepo(named, undefined)).toBe(named);
    }
    for (const refused of [
      'a\\b/c',
      'c:/x',
      '../x',
      'acme/..',
      'acme/..#branch',
      'acme/.',
      'acme/a b',
      'acme/b/c',
    ]) {
      expect(resolveRepositorySlug(refused)).toBeNull();
      expect(resolveProductionRepo(refused, 'acme')).toBeUndefined();
    }
    expect(resolveProductionRepo('..', 'acme')).toBeUndefined();
  });

  it('is the one rule Go and the clone check read: org/repo with an optional #branch', () => {
    expect(productionRepoPattern.test('acme/sdk#release')).toBe(true);
    expect(productionRepoPattern.test('sdk')).toBe(false);
  });
});
