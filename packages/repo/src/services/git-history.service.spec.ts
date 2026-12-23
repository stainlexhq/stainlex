import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitFileLimitChars, gitListLimitChars } from '../constants/git-command-limits.constant.js';
import { gitIdentityEnvironment } from '../constants/git-identity.constant.js';
import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import { GitFileTooLongException } from '../exceptions/git-file-too-long.exception.js';
import { RevisionNotFoundException } from '../exceptions/revision-not-found.exception.js';
import {
  commitFiles,
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GitRepositoryService } from './git-repository.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-git-history-'));

describe('GitHistoryService reads for the export check', () => {
  let repositoryPath: string;
  let keptCommit: string;
  let pendingCommit: string;
  const { history } = new GitRepositoryService(new RecordingProcessRunner(), gitExecutable);

  beforeAll(() => {
    repositoryPath = createRepository(scratchDirectory, 'sdk', 'generated', [
      ['api.md', '# API\n'],
    ]);
    keptCommit = commitFiles(repositoryPath, [['src/a.ts', 'export const a = 1;\n']], 'kept');
    pendingCommit = commitFiles(repositoryPath, [['src/b.ts', 'export const b = 2;\n']], 'pending');
    git(repositoryPath, ['checkout', '--quiet', '-b', 'next', 'generated~2']);
    git(repositoryPath, ['cherry-pick', keptCommit]);
    git(repositoryPath, ['tag', 'v1.0.0']);
    git(repositoryPath, ['tag', 'v1.1.0']);
  });

  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('lists only the commits cherry marks +', async () => {
    await expect(
      history.listUnintegratedCommits(repositoryPath, 'next', 'generated'),
    ).resolves.toEqual([pendingCommit]);
    await expect(
      history.listUnintegratedCommits(repositoryPath, 'generated', 'next'),
    ).resolves.toEqual([]);
  });

  it('refuses an unknown revision for git cherry', async () => {
    const failure = await history
      .listUnintegratedCommits(repositoryPath, '--all', 'generated')
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RevisionNotFoundException);
  });

  it('lists tags and the names at a revision root', async () => {
    await expect(history.listTags(repositoryPath)).resolves.toEqual(['v1.0.0', 'v1.1.0']);
    await expect(history.listRootEntries(repositoryPath, 'v1.0.0')).resolves.toEqual([
      'api.md',
      'src',
    ]);
  });

  it('reads a file from the object store, and gives null for a missing file or a directory', async () => {
    await expect(history.readFileAt(repositoryPath, 'generated', 'src/b.ts')).resolves.toBe(
      'export const b = 2;\n',
    );
    await expect(history.readFileAt(repositoryPath, 'next', 'src/b.ts')).resolves.toBeNull();
    await expect(history.readFileAt(repositoryPath, 'next', 'src')).resolves.toBeNull();
  });

  it('lists the entries of a directory at a revision, empty for a missing one', async () => {
    await expect(history.listDirectoryEntries(repositoryPath, 'next', 'src')).resolves.toEqual([
      'a.ts',
    ]);
    await expect(history.listDirectoryEntries(repositoryPath, 'next', 'absent')).resolves.toEqual(
      [],
    );
  });

  it('lists local branches and remote-tracking branches, never the remote HEAD', async () => {
    const clonePath = join(scratchDirectory, 'clone');
    git(scratchDirectory, ['clone', '--quiet', repositoryPath, clonePath]);

    await expect(history.listBranchRefs(repositoryPath)).resolves.toEqual([
      'refs/heads/generated',
      'refs/heads/next',
    ]);
    await expect(history.listBranchRefs(clonePath)).resolves.toEqual([
      'refs/heads/next',
      'refs/remotes/origin/generated',
      'refs/remotes/origin/next',
    ]);
  });

  it('refuses a plain directory inside a repository instead of reading the parent', async () => {
    const insideRepository = join(repositoryPath, 'src');

    await expect(history.listBranchRefs(insideRepository)).rejects.toBeInstanceOf(
      GitCommandFailedException,
    );
  });

  it('tells a shallow clone from a full repository', async () => {
    const shallowPath = join(scratchDirectory, 'shallow');
    git(scratchDirectory, [
      'clone',
      '--quiet',
      '--depth=1',
      '--branch=generated',
      `file://${repositoryPath.replaceAll('\\', '/')}`,
      shallowPath,
    ]);

    await expect(history.isShallow(shallowPath)).resolves.toBe(true);
    await expect(history.isShallow(repositoryPath)).resolves.toBe(false);
  });

  it('reads a bare mirror', async () => {
    const mirrorPath = join(scratchDirectory, 'mirror.git');
    git(scratchDirectory, ['clone', '--quiet', '--mirror', repositoryPath, mirrorPath]);

    await expect(history.listTags(mirrorPath)).resolves.toEqual(['v1.0.0', 'v1.1.0']);
    await expect(history.readFileAt(mirrorPath, 'refs/heads/next', 'api.md')).resolves.toBe(
      '# API\n',
    );
  });
});

describe('GitHistoryService reads for adoption preconditions', () => {
  const { history } = new GitRepositoryService(new RecordingProcessRunner(), gitExecutable);
  const adoptionScratch = mkdtempSync(join(tmpdir(), 'stainlex-git-adoption-'));
  const authorName = 'some-bot[bot]';
  const afterMs = Date.parse('2026-01-01T00:00:10Z');
  let repositoryPath: string;
  let sameSecondCommit: string;
  let lateCommit: string;

  /** Commits an empty change authored and committed by `name` at `isoTime` on the current branch. */
  function commitAuthoredBy(name: string, isoTime: string): string {
    git(repositoryPath, ['commit', '--quiet', '--allow-empty', '-m', `${name} ${isoTime}`], {
      GIT_AUTHOR_NAME: name,
      GIT_AUTHOR_DATE: isoTime,
      GIT_COMMITTER_DATE: isoTime,
    });
    return git(repositoryPath, ['rev-parse', 'HEAD']);
  }

  beforeAll(() => {
    repositoryPath = createRepository(adoptionScratch, 'authors', 'generated', [['a.txt', 'a\n']]);
    commitAuthoredBy(authorName, '2026-01-01T00:00:09Z');
    sameSecondCommit = commitAuthoredBy(authorName, '2026-01-01T00:00:10Z');
    git(repositoryPath, ['checkout', '--quiet', '-b', 'other']);
    lateCommit = commitAuthoredBy(authorName, '2026-01-01T00:00:11Z');
    commitAuthoredBy('someone-else', '2026-01-01T00:05:00Z');
  });

  afterAll(() => {
    rmSync(adoptionScratch, { recursive: true, force: true });
  });

  it('finds the commits one author wrote strictly after a time, on any branch', async () => {
    await expect(
      history.listAuthoredCommitsAfter(repositoryPath, authorName, afterMs),
    ).resolves.toEqual([lateCommit]);
    await expect(
      history.listAuthoredCommitsAfter(repositoryPath, authorName, afterMs - 1000),
    ).resolves.toEqual([lateCommit, sameSecondCommit]);
  });

  it('leaves out a commit authored in the freeze second itself', async () => {
    await expect(
      history.listAuthoredCommitsAfter(
        repositoryPath,
        authorName,
        Date.parse('2026-01-01T00:00:11Z'),
      ),
    ).resolves.toEqual([]);
  });

  it('still finds the genuine commit when a re-committed old one is listed ahead of it', async () => {
    const edgePath = createRepository(adoptionScratch, 'recommitted', 'generated', [
      ['a.txt', 'a\n'],
    ]);
    const commitAt = (authorDate: string, committerDate: string): string => {
      git(
        edgePath,
        ['commit', '--quiet', '--allow-empty', '-m', `${authorDate} ${committerDate}`],
        {
          GIT_AUTHOR_NAME: authorName,
          GIT_AUTHOR_DATE: authorDate,
          GIT_COMMITTER_DATE: committerDate,
        },
      );
      return git(edgePath, ['rev-parse', 'HEAD']);
    };
    const genuine = commitAt('2026-01-01T00:00:20Z', '2026-01-01T00:00:20Z');
    // Authored before the freeze, re-committed after it and newer than the genuine commit.
    commitAt('2026-01-01T00:00:05Z', '2026-01-01T00:00:30Z');

    await expect(history.listAuthoredCommitsAfter(edgePath, authorName, afterMs)).resolves.toEqual([
      genuine,
    ]);
  });

  it('matches the author name exactly, not as a substring', async () => {
    await expect(history.listAuthoredCommitsAfter(repositoryPath, 'bot', 0)).resolves.toEqual([]);
  });

  it('does not call a line-ending-only difference a change, and still sees a real one', async () => {
    const crlfPath = createRepository(adoptionScratch, 'crlf', 'main', [['f.txt', 'a\nb\n']]);
    writeFileSync(join(crlfPath, 'f.txt'), 'a\r\nb\r\n');
    await expect(history.readWorkingTreeStatus(crlfPath)).resolves.toEqual({
      branch: 'main',
      isDirty: false,
    });

    writeFileSync(join(crlfPath, 'f.txt'), 'a\r\nc\r\n');

    await expect(history.readWorkingTreeStatus(crlfPath)).resolves.toEqual({
      branch: 'main',
      isDirty: true,
    });
  });

  it('reads a clean tree, a dirty tree, a bare mirror and a detached head', async () => {
    await expect(history.readWorkingTreeStatus(repositoryPath)).resolves.toEqual({
      branch: 'other',
      isDirty: false,
    });
    writeFileSync(join(repositoryPath, 'untracked.txt'), 'x\n');
    await expect(history.readWorkingTreeStatus(repositoryPath)).resolves.toEqual({
      branch: 'other',
      isDirty: true,
    });
    const mirrorPath = join(adoptionScratch, 'authors.git');
    git(adoptionScratch, ['clone', '--quiet', '--mirror', repositoryPath, mirrorPath]);
    await expect(history.readWorkingTreeStatus(mirrorPath)).resolves.toMatchObject({
      isDirty: false,
    });
    git(repositoryPath, ['checkout', '--quiet', '--detach']);
    await expect(history.readWorkingTreeStatus(repositoryPath)).resolves.toEqual({
      branch: null,
      isDirty: true,
    });
  });
});

/**
 * Keeps at most `outputLimitChars` of stdout and says so, as core's `ChildProcessService` does,
 * with a buffer large enough to see a file past the file limit whole first.
 */
class LimitingProcessRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const child = spawnSync(request.command, request.args, {
      cwd: request.cwd,
      env: { ...request.environment },
      encoding: 'utf8',
      maxBuffer: 4 * gitFileLimitChars,
    });
    const stdout = child.stdout.slice(0, request.outputLimitChars);
    return Promise.resolve({
      exitCode: child.status,
      signal: child.signal,
      timedOut: false,
      spawnError: child.error?.message ?? null,
      stdout,
      stderr: child.stderr,
      output: stdout + child.stderr,
      outputHead: stdout + child.stderr,
      outputChars: child.stdout.length + child.stderr.length,
      isOutputCut: child.stdout.length > request.outputLimitChars,
    });
  }
}

describe('GitHistoryService.readFileAt reads whole files', () => {
  const runner = new LimitingProcessRunner();
  const { history } = new GitRepositoryService(runner, gitExecutable);
  const longChangelog = `# Changelog\n${'- a fix\n'.repeat(4_000)}`;
  const filesDirectory = mkdtempSync(join(tmpdir(), 'stainlex-git-long-files-'));
  let repositoryPath: string;

  beforeAll(() => {
    repositoryPath = createRepository(filesDirectory, 'long-files', 'main', [
      ['CHANGELOG.md', longChangelog],
      ['huge.txt', 'x'.repeat(gitFileLimitChars + 1)],
    ]);
  });

  afterAll(() => {
    rmSync(filesDirectory, { recursive: true, force: true });
  });

  it('reads a CHANGELOG longer than 20,000 characters whole, under the file limit', async () => {
    expect(longChangelog.length).toBeGreaterThan(20_000);

    await expect(history.readFileAt(repositoryPath, 'main', 'CHANGELOG.md')).resolves.toBe(
      longChangelog,
    );
    const blobRead = runner.requests.find(({ args }) => args.includes('blob'));
    expect(blobRead?.outputLimitChars).toBe(gitFileLimitChars);
  });

  it('raises GitFileTooLongException naming the path for a file over the file limit', async () => {
    await expect(history.readFileAt(repositoryPath, 'main', 'huge.txt')).rejects.toThrow(
      GitFileTooLongException,
    );
    await expect(history.readFileAt(repositoryPath, 'main', 'huge.txt')).rejects.toThrow(
      'main:huge.txt',
    );
  });
});

/**
 * Passes every command to a real git, except `git cherry`, whose output it reports as cut, as the
 * runner does for a list longer than the limit it was given.
 */
class CherryCutProcessRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];
  private readonly real = new LimitingProcessRunner();

  async run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const outcome = await this.real.run(request);
    return request.args.includes('cherry') ? { ...outcome, isOutputCut: true } : outcome;
  }
}

describe('GitHistoryService bounds the output of a mature repository', () => {
  const matureScratch = mkdtempSync(join(tmpdir(), 'stainlex-git-mature-'));
  const botName = 'some-bot[bot]';
  const freezeMs = Date.parse('2026-01-01T00:00:00Z');
  const botCommitCount = 1_000;
  let repositoryPath: string;

  /** Writes `botCommitCount` empty commits authored by the bot, all before the freeze, with one `git fast-import`. */
  function importBotCommits(): void {
    const stream = Array.from({ length: botCommitCount }, (_, index) => {
      const seconds = Math.floor(freezeMs / 1000) - 10_000 + index;
      const message = `chore: regenerate the generated sources of the client library ${String(index)}`;
      return [
        'commit refs/heads/generated',
        `author ${botName} <bot@example.com> ${String(seconds)} +0000`,
        `committer ${botName} <bot@example.com> ${String(seconds)} +0000`,
        `data ${String(message.length)}`,
        message,
        '',
      ].join('\n');
    }).join('\n');
    spawnSync(gitExecutable, ['fast-import', '--quiet'], {
      cwd: repositoryPath,
      env: gitIdentityEnvironment,
      input: stream,
    });
  }

  beforeAll(() => {
    repositoryPath = createRepository(matureScratch, 'mature', 'main', [['a.txt', 'a\n']]);
    importBotCommits();
  });

  afterAll(() => {
    rmSync(matureScratch, { recursive: true, force: true });
  });

  it('adopts a repository whose bot history is longer than the list limit', async () => {
    const runner = new LimitingProcessRunner();
    const { history } = new GitRepositoryService(runner, gitExecutable);
    expect(git(repositoryPath, ['rev-list', '--count', 'generated'])).toBe(String(botCommitCount));

    await expect(
      history.listAuthoredCommitsAfter(repositoryPath, botName, freezeMs),
    ).resolves.toEqual([]);
  });

  it('bounds the bot probe by the freeze without a count limit', async () => {
    const runner = new LimitingProcessRunner();
    const { history } = new GitRepositoryService(runner, gitExecutable);

    await history.listAuthoredCommitsAfter(repositoryPath, botName, freezeMs);

    const probe = runner.requests.find(({ args }) => args.includes('--fixed-strings'));
    expect(probe?.args).not.toContain('--max-count=1');
    expect(probe?.outputLimitChars).toBe(gitListLimitChars);
    expect(probe?.args).toContain(`--since=${String(freezeMs / 1000)}`);
  });

  it('fails honestly above the list limit', async () => {
    const runner = new CherryCutProcessRunner();
    const { history } = new GitRepositoryService(runner, gitExecutable);

    await expect(
      history.listUnintegratedCommits(repositoryPath, 'main', 'generated'),
    ).rejects.toThrow('its output was too long');
    const cherry = runner.requests.find(({ args }) => args.includes('cherry'));
    expect(cherry?.outputLimitChars).toBe(gitListLimitChars);
  });
});
