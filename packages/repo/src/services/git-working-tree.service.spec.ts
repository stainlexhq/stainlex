import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-git-working-tree-'));
const { workingTree } = new GitRepositoryService(new RecordingProcessRunner(), gitExecutable);

describe('GitWorkingTreeService', () => {
  let repositoryPath: string;
  let count = 0;

  beforeEach(() => {
    count += 1;
    repositoryPath = createRepository(scratchDirectory, `repo-${String(count)}`, 'main', [
      ['stainless.yml', 'organization:\n  name: acme\n'],
      ['src/keep.ts', 'export {};\n'],
    ]);
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('finds the root of the working tree from a subdirectory', async () => {
    expect(await workingTree.findWorkTreeRoot(join(repositoryPath, 'src'))).toBe(
      resolve(repositoryPath),
    );
  });

  it('finds no working tree in a plain directory', async () => {
    const plainDirectory = join(scratchDirectory, `plain-${String(count)}`);
    mkdirSync(plainDirectory);

    expect(await workingTree.findWorkTreeRoot(plainDirectory)).toBeNull();
  });

  it('reads a clean, a modified, a staged and an untracked file', async () => {
    writeFileSync(join(repositoryPath, 'src/keep.ts'), 'export const changed = 1;\n');
    writeFileSync(join(repositoryPath, 'staged.yml'), 'a: 1\n');
    git(repositoryPath, ['add', 'staged.yml']);
    writeFileSync(join(repositoryPath, 'new.yml'), 'b: 2\n');

    const states = await workingTree.readPathStates(repositoryPath, [
      'stainless.yml',
      'src/keep.ts',
      'staged.yml',
      'new.yml',
    ]);

    expect(states).toEqual([
      { path: 'stainless.yml', isTracked: true, isStaged: false, isModified: false },
      { path: 'src/keep.ts', isTracked: true, isStaged: false, isModified: true },
      { path: 'staged.yml', isTracked: true, isStaged: true, isModified: false },
      { path: 'new.yml', isTracked: false, isStaged: false, isModified: false },
    ]);
  });

  it('reads an ignored file as untracked', async () => {
    writeFileSync(join(repositoryPath, '.gitignore'), 'ignored.yml\n');
    writeFileSync(join(repositoryPath, 'ignored.yml'), 'c: 3\n');

    const [state] = await workingTree.readPathStates(repositoryPath, ['ignored.yml']);

    expect(state).toEqual({
      path: 'ignored.yml',
      isTracked: false,
      isStaged: false,
      isModified: false,
    });
  });

  it('moves with git mv, so the index records a rename, and commits nothing', async () => {
    const head = git(repositoryPath, ['rev-parse', 'HEAD']);

    await workingTree.move(repositoryPath, 'stainless.yml', 'stainlex.yml');

    expect(readFileSync(join(repositoryPath, 'stainlex.yml'), 'utf8')).toBe(
      'organization:\n  name: acme\n',
    );
    expect(git(repositoryPath, ['status', '--porcelain'])).toBe('R  stainless.yml -> stainlex.yml');
    expect(git(repositoryPath, ['rev-parse', 'HEAD'])).toBe(head);
  });

  it('removes with git rm and touches no other file', async () => {
    await workingTree.remove(repositoryPath, 'stainless.yml');

    expect(git(repositoryPath, ['status', '--porcelain'])).toBe('D  stainless.yml');
  });
});
