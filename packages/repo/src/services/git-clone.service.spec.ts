import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import {
  commitFiles,
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-git-clone-'));

/** Every ref with its object, as `for-each-ref` prints them, with no optional lock taken. */
function listRefs(repositoryPath: string): string {
  return git(repositoryPath, [
    '--no-optional-locks',
    'for-each-ref',
    '--format=%(refname) %(objectname)',
  ]);
}

/** What a read could change in a working clone: its refs, `HEAD`, its index bytes and its status. */
function captureState(repositoryPath: string): readonly string[] {
  const index = readFileSync(join(repositoryPath, '.git', 'index'));
  return [
    listRefs(repositoryPath),
    git(repositoryPath, ['--no-optional-locks', 'symbolic-ref', 'HEAD']),
    createHash('sha256').update(index).digest('hex'),
    git(repositoryPath, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all']),
  ];
}

describe('GitCloneService', () => {
  const { clones } = new GitRepositoryService(new RecordingProcessRunner(), gitExecutable);
  let sourcePath: string;
  let configPath: string;

  beforeAll(() => {
    sourcePath = createRepository(scratchDirectory, 'sdk', 'next', [['README.md', '# sdk\n']]);
    git(sourcePath, ['branch', 'generated']);
    commitFiles(sourcePath, [['src/client.ts', 'export {};\n']], 'custom');
    git(sourcePath, ['tag', 'v1.0.0']);
    git(sourcePath, ['update-ref', 'refs/remotes/origin/next', 'generated']);
    writeFileSync(join(sourcePath, 'uncommitted.txt'), 'kept\n');
    configPath = createRepository(scratchDirectory, 'config', 'main', [['stainless.yml', 'a\n']]);
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('copies every ref verbatim and leaves the source unchanged', async () => {
    const before = captureState(sourcePath);
    const clonePath = join(scratchDirectory, 'copy');
    mkdirSync(clonePath);

    await clones.cloneAllRefs(sourcePath, clonePath);

    expect(captureState(sourcePath)).toEqual(before);
    expect(listRefs(clonePath)).toBe(listRefs(sourcePath));
    expect(git(clonePath, ['remote'])).toBe('');
  });

  it('clones a remote with origin configured and its tracking refs, leaving the source unchanged', async () => {
    const before = captureState(sourcePath);
    const clonePath = join(scratchDirectory, 'remote-clone');

    await clones.cloneRemote(sourcePath, clonePath);

    expect(captureState(sourcePath)).toEqual(before);
    expect(git(clonePath, ['remote', 'get-url', 'origin'])).toBe(sourcePath);
    expect(git(clonePath, ['rev-parse', 'refs/remotes/origin/generated'])).toBe(
      git(sourcePath, ['rev-parse', 'generated']),
    );
    expect(git(clonePath, ['symbolic-ref', '--short', 'HEAD'])).toBe('next');
  });

  it('fetches another repository revision into a named ref', async () => {
    const clonePath = join(scratchDirectory, 'with-config');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);

    const commit = await clones.fetchRevision(clonePath, {
      sourcePath: configPath,
      revision: 'HEAD',
      ref: 'refs/stainlex/config-repository',
    });

    expect(commit).toBe(git(configPath, ['rev-parse', 'HEAD']));
    expect(git(clonePath, ['rev-parse', 'refs/stainlex/config-repository'])).toBe(commit);
  });

  it('detaches HEAD with the index at a commit, writing no working-tree file', async () => {
    const clonePath = join(scratchDirectory, 'detached');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);
    const generated = git(sourcePath, ['rev-parse', 'generated']);

    await clones.detachAt(clonePath, generated);

    expect(git(clonePath, ['rev-parse', 'HEAD'])).toBe(generated);
    expect(git(clonePath, ['ls-files'])).toBe('README.md');
    expect(existsSync(join(clonePath, 'README.md'))).toBe(false);
  });

  it('lists the paths a working tree adds, changes and deletes against a commit, leaving the index alone', async () => {
    const clonePath = join(scratchDirectory, 'changed');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);
    const next = git(sourcePath, ['rev-parse', 'next']);
    await clones.detachAt(clonePath, next);
    const indexBefore = readFileSync(join(clonePath, '.git', 'index'));
    mkdirSync(join(clonePath, 'src'));
    writeFileSync(join(clonePath, 'src', 'client.ts'), 'export const changed = 1;\n');
    writeFileSync(join(clonePath, 'Z new.txt'), 'added\n');
    writeFileSync(join(clonePath, 'a-new.txt'), 'added\n');

    const paths = await clones.listChangedPaths(clonePath, next);

    expect(paths).toEqual(['README.md', 'Z new.txt', 'a-new.txt', 'src/client.ts']);
    expect(readFileSync(join(clonePath, '.git', 'index'))).toEqual(indexBefore);
  });

  it('writes the working tree as staging it would commit, leaving out ignored files and the index', async () => {
    const clonePath = join(scratchDirectory, 'archived');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);
    const next = git(sourcePath, ['rev-parse', 'next']);
    await clones.detachAt(clonePath, next);
    const indexBefore = readFileSync(join(clonePath, '.git', 'index'));
    writeFileSync(join(clonePath, '.gitignore'), 'ignored.txt\n');
    writeFileSync(join(clonePath, 'ignored.txt'), 'local\n');
    writeFileSync(join(clonePath, 'kept.txt'), 'kept\n');
    const targetDirectory = join(scratchDirectory, 'archived-tree');

    await clones.archiveWorkingTree(clonePath, next, targetDirectory);

    expect(readdirSync(targetDirectory).sort()).toEqual(['.gitignore', 'kept.txt']);
    expect(readFileSync(join(clonePath, '.git', 'index'))).toEqual(indexBefore);
  });

  it('commits the working tree as staging it would, a child of the commit, by the author given', async () => {
    const clonePath = join(scratchDirectory, 'committed');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);
    const next = git(sourcePath, ['rev-parse', 'next']);
    await clones.detachAt(clonePath, next);
    const indexBefore = readFileSync(join(clonePath, '.git', 'index'));
    const refsBefore = listRefs(clonePath);
    writeFileSync(join(clonePath, '.gitignore'), 'ignored.txt\n');
    writeFileSync(join(clonePath, 'ignored.txt'), 'local\n');
    writeFileSync(join(clonePath, 'README.md'), '# regenerated\n');

    const commit = await clones.commitWorkingTree(
      clonePath,
      next,
      { text: 'chore: regenerate', trailers: [{ key: 'Stainlex-Generator', value: '1.0.0' }] },
      { name: 'acme-codegen[bot]', email: 'codegen@acme.invalid' },
    );

    expect(git(clonePath, ['rev-parse', `${commit}^`])).toBe(next);
    expect(git(clonePath, ['ls-tree', '--name-only', commit]).split('\n')).toEqual([
      '.gitignore',
      'README.md',
    ]);
    expect(git(clonePath, ['log', '-1', '--format=%an <%ae>', commit])).toBe(
      'acme-codegen[bot] <codegen@acme.invalid>',
    );
    expect(git(clonePath, ['log', '-1', '--format=%B', commit])).toBe(
      'chore: regenerate\n\nStainlex-Generator: 1.0.0',
    );
    expect(listRefs(clonePath)).toBe(refsBefore);
    expect(readFileSync(join(clonePath, '.git', 'index'))).toEqual(indexBefore);
  });

  it('commits a working tree equal to the commit as an empty child, so the record is never skipped', async () => {
    const clonePath = join(scratchDirectory, 'committed-empty');
    mkdirSync(clonePath);
    await clones.cloneAllRefs(sourcePath, clonePath);
    const generated = git(sourcePath, ['rev-parse', 'generated']);
    await clones.detachAt(clonePath, generated);
    writeFileSync(join(clonePath, 'README.md'), '# sdk\n');

    const commit = await clones.commitWorkingTree(
      clonePath,
      generated,
      { text: 'chore: regenerate', trailers: [] },
      { name: 'acme-codegen[bot]', email: 'codegen@acme.invalid' },
    );

    expect(git(clonePath, ['rev-parse', `${commit}^`])).toBe(generated);
    expect(git(clonePath, ['rev-parse', `${commit}^{tree}`])).toBe(
      git(clonePath, ['rev-parse', `${generated}^{tree}`]),
    );
  });

  it('lists the lines one commit adds over another under a directory, with their new line numbers', async () => {
    const repositoryPath = createRepository(scratchDirectory, 'added-lines', 'main', [
      ['.github/workflows/ci.yml', 'name: ci\non: push\njobs: {}\n'],
      ['.github/workflows/gone.yml', 'name: gone\n'],
      ['README.md', '# readme\n'],
    ]);
    const from = git(repositoryPath, ['rev-parse', 'HEAD']);
    git(repositoryPath, ['rm', '--quiet', '.github/workflows/gone.yml']);
    const to = commitFiles(
      repositoryPath,
      [
        ['.github/workflows/ci.yml', 'name: ci\non: push\nenv:\n  A: 1\njobs: {}\n'],
        ['.github/workflows/new sync.yml', 'name: sync\r\n+++ b/odd\r\n'],
        ['.github/logo.png', 'binary\0bytes\n'],
        ['README.md', '# readme\nmore\n'],
      ],
      'custom',
    );

    expect(await clones.listAddedLines(repositoryPath, from, to, '.github')).toEqual([
      { path: '.github/workflows/ci.yml', line: 3, text: 'env:' },
      { path: '.github/workflows/ci.yml', line: 4, text: '  A: 1' },
      { path: '.github/workflows/new sync.yml', line: 1, text: 'name: sync' },
      { path: '.github/workflows/new sync.yml', line: 2, text: '+++ b/odd' },
    ]);
  });

  it('restarts the line count at each hunk and ignores the no-final-newline marker', async () => {
    const repositoryPath = createRepository(scratchDirectory, 'added-hunks', 'main', [
      ['.github/workflows/two.yml', 'a\nb\nc\nd\ne\nf\ng'],
    ]);
    const from = git(repositoryPath, ['rev-parse', 'HEAD']);
    const to = commitFiles(
      repositoryPath,
      [['.github/workflows/two.yml', 'a\nnew1\nb\nc\nd\ne\nf\ng\nnew2']],
      'custom',
    );

    expect(await clones.listAddedLines(repositoryPath, from, to, '.github')).toEqual([
      { path: '.github/workflows/two.yml', line: 2, text: 'new1' },
      { path: '.github/workflows/two.yml', line: 8, text: 'g' },
      { path: '.github/workflows/two.yml', line: 9, text: 'new2' },
    ]);
  });

  it('refuses a source that is a plain directory, never reading a repository above it', async () => {
    const plainPath = join(sourcePath, 'src');
    const clonePath = join(scratchDirectory, 'from-plain');
    mkdirSync(clonePath);

    await expect(clones.cloneAllRefs(plainPath, clonePath)).rejects.toThrow(
      GitCommandFailedException,
    );
  });

  it('resolves a working tree, its .git directory and a subdirectory to the top level, and a bare repository to itself', async () => {
    const barePath = join(scratchDirectory, 'sdk-bare.git');
    git(scratchDirectory, ['clone', '--quiet', '--bare', sourcePath, barePath]);
    const topLevel = realpathSync.native(sourcePath);
    // Git can name one directory by a short (8.3) and a long name on Windows; it counts once.
    const realRoots = async (path: string): Promise<readonly string[]> => [
      ...new Set(
        (await clones.resolveRepositoryRoots(path)).map((root) => realpathSync.native(root)),
      ),
    ];

    expect(await realRoots(sourcePath)).toContain(topLevel);
    expect(await realRoots(join(sourcePath, '.git'))).toEqual([topLevel]);
    expect(await realRoots(barePath)).toEqual([realpathSync.native(barePath)]);
    await expect(clones.resolveRepositoryRoots(join(sourcePath, 'src'))).rejects.toThrow(
      GitCommandFailedException,
    );
  });

  it('lists every linked worktree as a root, from the main tree, its .git directory and the worktree .git file', async () => {
    const worktreePath = join(scratchDirectory, 'sdk-wt');
    git(sourcePath, ['worktree', 'add', '--quiet', '--detach', worktreePath, 'generated']);
    const realWorktree = realpathSync.native(worktreePath);
    const realRoots = async (path: string): Promise<readonly string[]> =>
      (await clones.resolveRepositoryRoots(path)).map((root) => realpathSync.native(root));

    expect(await realRoots(sourcePath)).toContain(realWorktree);
    expect(await realRoots(join(sourcePath, '.git'))).toContain(realWorktree);
    expect(await realRoots(join(worktreePath, '.git'))).toEqual(
      expect.arrayContaining([realWorktree, realpathSync.native(sourcePath)]),
    );
  });

  it('names a remote it cannot reach without its credentials, in the arguments and in what git said', async () => {
    const cloning = clones.cloneRemote(
      'http://bot:s3cret%40x@127.0.0.1:1/o/r.git',
      join(scratchDirectory, 'unreachable'),
    );

    await expect(cloning).rejects.toThrow(/clone .*http:\/\/127\.0\.0\.1:1\/o\/r\.git/u);
    await expect(cloning).rejects.not.toThrow(/s3cret|bot/u);
  });
});
