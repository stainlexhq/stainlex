import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IChildProcessOutcome, IChildProcessRequest } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import { GitFileTooLongException } from '../exceptions/git-file-too-long.exception.js';
import { RevisionNotFoundException } from '../exceptions/revision-not-found.exception.js';
import type { IDatedCommit } from '../interfaces/i-dated-commit.js';
import {
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-git-path-history-'));

/** The committer seconds of each commit the fixture writes after its root, oldest first. */
const commitSeconds = [1_700_000_100, 1_700_000_200, 1_700_000_300] as const;

/** Writes one file and commits it at a fixed committer and author time. */
function commitAt(repositoryPath: string, path: string, content: string, seconds: number): string {
  const date = `@${String(seconds)} +0000`;
  writeFileSync(join(repositoryPath, path), content);
  git(repositoryPath, ['add', '--all']);
  git(repositoryPath, ['commit', '--quiet', '-m', path], {
    GIT_COMMITTER_DATE: date,
    GIT_AUTHOR_DATE: date,
  });
  return git(repositoryPath, ['rev-parse', 'HEAD']);
}

/** Runs git as {@link RecordingProcessRunner} does, but reports every `ls-tree` listing as cut. */
class CuttingListingRunner extends RecordingProcessRunner {
  override run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    const outcome = super.run(request);
    return request.args.includes('ls-tree')
      ? outcome.then((printed) => ({ ...printed, isOutputCut: true }))
      : outcome;
  }
}

describe('GitPathHistoryService', () => {
  const runner = new RecordingProcessRunner();
  const { pathHistory } = new GitRepositoryService(runner, gitExecutable);
  let repositoryPath: string;
  let rootCommit: string;
  const commits: string[] = [];

  beforeAll(() => {
    repositoryPath = createRepository(scratchDirectory, 'config', 'main', [
      ['stainless.yml', 'organization: {}\n'],
      ['openapi.yml', 'openapi: 3.1.0\n'],
    ]);
    rootCommit = git(repositoryPath, ['rev-parse', 'HEAD']);
    const edits: ReadonlyArray<readonly [string, string]> = [
      ['stainless.yml', 'organization: { name: a }\n'],
      ['README.md', '# notes\n'],
      ['openapi.yml', 'openapi: 3.1.1\n'],
    ];
    edits.forEach(([path, content], index) => {
      commits.push(commitAt(repositoryPath, path, content, commitSeconds[index] ?? 0));
    });
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('reads a commit with its first parent and committer seconds', async () => {
    const [, second = ''] = commits;
    const dated: IDatedCommit = await pathHistory.readDatedCommit(repositoryPath, second);

    expect(dated).toEqual({
      commit: second,
      parent: commits[0],
      committedAtSeconds: commitSeconds[1],
    });
    await expect(pathHistory.readDatedCommit(repositoryPath, rootCommit)).resolves.toMatchObject({
      parent: null,
    });
  });

  it('lists only the commits in the window that change the paths, newest first', async () => {
    const [first = '', , third = ''] = commits;
    const changing = await pathHistory.listCommitsChanging(
      repositoryPath,
      'main',
      ['stainless.yml', 'openapi.yml'],
      { afterSeconds: commitSeconds[0] - 1, untilSeconds: commitSeconds[2] },
    );

    expect(changing.map(({ commit }) => commit)).toEqual([third, first]);
    const narrowed = await pathHistory.listCommitsChanging(
      repositoryPath,
      'main',
      ['stainless.yml', 'openapi.yml'],
      { afterSeconds: commitSeconds[0], untilSeconds: commitSeconds[1] },
    );
    expect(narrowed).toEqual([]);
  });

  it('reads blob ids equal to the id computed from the same bytes', async () => {
    const blobId = await pathHistory.readBlobId(repositoryPath, 'main', 'openapi.yml');

    expect(blobId).toBe(pathHistory.computeBlobId(new TextEncoder().encode('openapi: 3.1.1\n')));
    expect(blobId).toBe(git(repositoryPath, ['rev-parse', 'main:openapi.yml']));
    await expect(pathHistory.readBlobId(repositoryPath, 'main', 'missing.yml')).resolves.toBeNull();
  });

  it("reads a regular file's exact bytes from a commit's tree, never the working tree, and no symlink", async () => {
    const assetsPath = createRepository(scratchDirectory, 'assets', 'main', [['a.txt', 'a\n']]);
    const bytes = Buffer.from([0x00, 0xff, 0x80, 0x0d, 0x0a, 0xc3]);
    mkdirSync(join(assetsPath, 'dist'));
    writeFileSync(join(assetsPath, 'dist', 'cli.bin'), bytes);
    writeFileSync(join(assetsPath, 'outside.txt'), '/etc/hostname');
    const linkBlob = git(assetsPath, ['hash-object', '-w', 'outside.txt']);
    git(assetsPath, ['add', 'dist/cli.bin']);
    git(assetsPath, ['update-index', '--add', '--cacheinfo', `120000,${linkBlob},escape`]);
    git(assetsPath, ['commit', '--quiet', '-m', 'assets']);
    const commit = git(assetsPath, ['rev-parse', 'HEAD']);
    writeFileSync(join(assetsPath, 'dist', 'cli.bin'), 'changed in the working tree');
    writeFileSync(join(assetsPath, 'untracked.txt'), 'only on disk');

    const read = await pathHistory.readFileBytesAt(assetsPath, commit, 'dist/cli.bin');

    expect(read).toEqual(bytes);
    await expect(pathHistory.readFileBytesAt(assetsPath, commit, 'escape')).resolves.toBeNull();
    await expect(
      pathHistory.readFileBytesAt(assetsPath, commit, 'untracked.txt'),
    ).resolves.toBeNull();
    await expect(pathHistory.readFileBytesAt(assetsPath, commit, 'dist')).resolves.toBeNull();
    await expect(pathHistory.readFileBytesAt(assetsPath, commit, 'dist/')).resolves.toBeNull();
  });

  it('refuses a plain directory inside another repository instead of reading that repository', async () => {
    const plainDirectory = join(repositoryPath, 'plain');
    mkdirSync(plainDirectory);
    const failure = await pathHistory
      .readBlobId(plainDirectory, 'HEAD', 'stainless.yml')
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(GitCommandFailedException);
  });

  it('lists every file at a revision whatever its depth, with no directory and no quoted path', async () => {
    const deepPath = createRepository(scratchDirectory, 'deep', 'main', [
      ['api.md', '# API\n'],
      ['src/acme/version.py', '__version__ = "1.0.0"\n'],
      ['docs/caf\u00e9 notes.md', 'notes\n'],
    ]);

    await expect(pathHistory.listFilesAt(deepPath, 'main')).resolves.toEqual([
      'api.md',
      'docs/caf\u00e9 notes.md',
      'src/acme/version.py',
    ]);
    await expect(pathHistory.listFilesAt(deepPath, 'no-such-revision')).rejects.toThrow(
      RevisionNotFoundException,
    );
  });

  it('raises GitFileTooLongException rather than return a cut file list', async () => {
    const { pathHistory: cuttingHistory } = new GitRepositoryService(
      new CuttingListingRunner(),
      gitExecutable,
    );

    await expect(cuttingHistory.listFilesAt(repositoryPath, 'main')).rejects.toThrow(
      GitFileTooLongException,
    );
  });

  it('finds a staged rename at HEAD, then the parent of the commit that made it, and no other', async () => {
    const config = Array.from({ length: 12 }, (_, index) => `key_${String(index)}: value\n`).join(
      '',
    );
    const renamedPath = createRepository(scratchDirectory, 'renamed', 'main', [
      ['stainless.yml', config],
      ['openapi.yml', 'openapi: 3.1.0\n'],
    ]);
    const original = git(renamedPath, ['rev-parse', 'HEAD']);
    git(renamedPath, ['mv', 'stainless.yml', 'stainlex.yml']);
    writeFileSync(join(renamedPath, 'stainlex.yml'), `# a modeline\n${config}`);

    const staged = await pathHistory.findRenameSource(renamedPath, 'stainlex.yml');
    const committed = commitAt(renamedPath, 'notes.md', 'later\n', commitSeconds[0]);
    commitAt(renamedPath, 'notes.md', 'later still\n', commitSeconds[1]);
    const found = await pathHistory.findRenameSource(renamedPath, 'stainlex.yml');

    expect(staged).toEqual({ revision: 'HEAD', path: 'stainless.yml' });
    expect(found).toEqual({ revision: `${committed}^`, path: 'stainless.yml' });
    expect(git(renamedPath, ['rev-parse', found?.revision ?? ''])).toBe(original);
    expect(await pathHistory.findRenameSource(renamedPath, 'openapi.yml')).toBeNull();
  });

  it('refuses an unknown revision', async () => {
    const failure = await pathHistory
      .readDatedCommit(repositoryPath, '--all')
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevisionNotFoundException);
  });

  it('pins discovery and takes no optional locks on every read', () => {
    const reads = runner.requests.filter(({ cwd }) => cwd === repositoryPath);

    expect(reads.length).toBeGreaterThan(0);
    for (const request of reads) {
      expect(request.environment).toMatchObject({
        GIT_CEILING_DIRECTORIES: scratchDirectory,
        GIT_OPTIONAL_LOCKS: '0',
      });
    }
  });
});
