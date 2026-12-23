import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';

import type { IAddedLine } from '../interfaces/i-added-line.js';
import type { IGitCommitMessage } from '../interfaces/i-git-commit-message.js';
import type { IGitIdentity } from '../interfaces/i-git-identity.js';
import type { IRevisionFetch } from '../interfaces/i-revision-fetch.js';
import type { GitCommandService } from './git-command.service.js';

/** The field of `git worktree list --porcelain` that names a worktree's directory. */
const worktreeFieldPrefix = 'worktree ';

/** Copies every ref of the source, branches, remote-tracking branches and tags alike, to the same name. */
const allRefsRefspec = '+refs/*:refs/*';

/** The newer-side start in a hunk's `@@ -start[,lines] +start[,lines] @@` line. */
const hunkNewStartPattern = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** The options every diff read here takes: no external diff, textconv, colour or rename detection. */
const plainDiffOptions: readonly string[] = [
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--no-renames',
];

/**
 * Reads the added lines out of one file's zero-context diff.
 *
 * @param path - the file, as the newer commit names it.
 * @param diff - `git diff --unified=0` of that one file.
 * @returns each added line with its newer-side number, in diff order; none for a binary file,
 *   which has no hunk.
 */
function readAddedLines(path: string, diff: string): readonly IAddedLine[] {
  const rows = diff.split('\n');
  const firstHunk = rows.findIndex((row) => hunkNewStartPattern.test(row));
  const added: IAddedLine[] = [];
  let line = 0;
  // The file header ends at the first hunk, so a header line is never read as an added line.
  for (const row of firstHunk === -1 ? [] : rows.slice(firstHunk)) {
    const hunkStart = hunkNewStartPattern.exec(row);
    if (hunkStart !== null) {
      line = Number(hunkStart[1]);
    } else if (row.startsWith('+')) {
      added.push({ path, line, text: row.slice(1).replace(/\r$/, '') });
      line += 1;
    }
  }
  return added;
}

/**
 * Makes and prepares the scratch clone `stainlex adopt` works in (F46, M7 design §3.3, decision
 * 2), so every later git operation runs there and the user's repository is only ever read.
 *
 * @remarks
 * - The clone is `git init` plus one `git fetch` of every ref to the same name, not `git clone`: a
 *   plain clone keeps only `HEAD` as a local branch and renames the rest `refs/remotes/origin/*`,
 *   losing the source's own remote-tracking branches, which adopt's layout and preconditions read.
 * - No remote is configured, so nothing run in the clone can push back to the user's repository.
 * - A fetch from a local path runs `git upload-pack` in the source, which only reads it. It finds
 *   the repository at the path itself (`<path>`, `<path>/.git` or `<path>.git`) and never looks
 *   in the directories above, so a plain directory inside another repository is refused. The
 *   source is marked safe on the command line too, for a checkout owned by another user.
 */
export class GitCloneService {
  /**
   * @param commands - runs each git command, isolated and with the fixed options.
   */
  constructor(private readonly commands: GitCommandService) {}

  /**
   * Creates a repository in an empty directory holding every ref of the source, verbatim.
   *
   * @param sourcePath - the repository to copy: a working clone or a bare mirror. It is never written.
   * @param directory - an existing, empty directory to create the clone in.
   * @returns once the clone holds every ref.
   * @throws GitCommandFailedException when git cannot run or the source is not a repository.
   */
  async cloneAllRefs(sourcePath: string, directory: string): Promise<void> {
    await this.commands.runSucceeding(directory, ['init', '--quiet'], {});
    await this.fetch(directory, sourcePath, ['--update-head-ok', sourcePath, allRefsRefspec]);
  }

  /**
   * Clones a remote with `origin` configured and its default branch checked out, as `git clone`
   * makes it: a working repository whose remote-tracking refs a fast-forward push and fetch read.
   *
   * @param remoteUrl - the remote: a URL or a local path, absolute.
   * @param directory - where the clone is made; it must not exist, or be empty.
   * @returns once the clone is made.
   * @throws GitCommandFailedException when git cannot run or the remote cannot be read.
   */
  async cloneRemote(remoteUrl: string, directory: string): Promise<void> {
    await this.commands.runSucceeding(
      dirname(directory),
      ['clone', '--quiet', '--', remoteUrl, directory],
      {},
    );
  }

  /**
   * Finds the directories a repository's files live under, so a caller can refuse to write inside
   * one: the working tree's top level, for a path given as the working tree, a subdirectory or its
   * `.git` directory; the repository's own directory for a bare one; and every linked worktree
   * (`git worktree list`), whichever of them the path names. Read only, with discovery pinned to
   * the path and no optional lock.
   *
   * @param repositoryPath - the repository as the user gave it; a `.git` file (a linked worktree's
   *   or a submodule's) is read from the directory that holds it.
   * @returns the directories, absolute and each once; a working tree's top level comes first.
   * @throws GitCommandFailedException when git cannot run, the path is not a repository, or the
   *   worktree list is longer than the kept output.
   */
  async resolveRepositoryRoots(repositoryPath: string): Promise<readonly string[]> {
    const isGitFile = (await stat(repositoryPath).catch(() => null))?.isFile() === true;
    const directory = isGitFile ? dirname(repositoryPath) : repositoryPath;
    const environment = { ...this.commands.pinDiscovery(directory), GIT_OPTIONAL_LOCKS: '0' };
    const gitArguments = [
      'rev-parse',
      '--path-format=absolute',
      '--is-bare-repository',
      '--git-common-dir',
    ];
    const outcome = await this.commands.runGit(directory, gitArguments, environment);
    this.commands.assertSucceeded(directory, gitArguments, outcome);
    const [isBare = '', commonDirectory = ''] = outcome.stdout.trim().split(/\r?\n/);
    const worktrees = await this.listWorktrees(directory, environment);
    if (isBare === 'true') {
      return [...new Set([resolve(directory), ...worktrees])];
    }
    const topLevel = await this.commands.runGit(
      directory,
      ['rev-parse', '--show-toplevel'],
      environment,
    );
    // Inside a `.git` directory there is no top level to show; the common directory's parent is it.
    const ownTopLevel = topLevel.exitCode === 0 ? [resolve(topLevel.stdout.trim())] : [];
    return [...new Set([...ownTopLevel, resolve(dirname(commonDirectory)), ...worktrees])];
  }

  /**
   * Lists every working tree of a repository, the main one and each linked one, read only.
   *
   * @param directory - a directory git finds the repository from.
   * @param environment - the pinned, lock-free environment.
   * @returns each worktree's directory, absolute, in git's order.
   * @throws GitCommandFailedException when git cannot run or the list was cut.
   */
  private async listWorktrees(
    directory: string,
    environment: Readonly<Record<string, string>>,
  ): Promise<readonly string[]> {
    const gitArguments = ['worktree', 'list', '--porcelain', '-z'];
    const outcome = await this.commands.runGit(directory, gitArguments, environment);
    this.commands.assertSucceeded(directory, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitCommandFailedException(directory, gitArguments, 'its output was too long');
    }
    return outcome.stdout
      .split('\0')
      .filter((field) => field.startsWith(worktreeFieldPrefix))
      .map((field) => resolve(field.slice(worktreeFieldPrefix.length)));
  }

  /**
   * Copies one revision of another repository into the clone under a ref of its own.
   *
   * @param repositoryPath - the scratch clone.
   * @param revisionFetch - the repository, its revision and the ref to store it under.
   * @returns the commit the ref now names.
   * @throws GitCommandFailedException when git cannot run, or the source has no such revision.
   */
  async fetchRevision(repositoryPath: string, revisionFetch: IRevisionFetch): Promise<string> {
    const { sourcePath, revision, ref } = revisionFetch;
    await this.fetch(repositoryPath, sourcePath, [sourcePath, `+${revision}:${ref}`]);
    return this.commands.readSucceeding(repositoryPath, ['rev-parse', '--verify', ref]);
  }

  /**
   * Detaches `HEAD` at a commit and reads its tree into the index, leaving the working tree as it
   * is, so the files written there afterwards show as their difference from that commit.
   *
   * @param repositoryPath - the scratch clone.
   * @param commit - the commit, by full hash.
   * @returns once `HEAD` and the index are at the commit.
   * @throws GitCommandFailedException when git cannot run or there is no such commit.
   */
  async detachAt(repositoryPath: string, commit: string): Promise<void> {
    await this.commands.runSucceeding(
      repositoryPath,
      ['update-ref', '--no-deref', 'HEAD', commit],
      {},
    );
    await this.commands.runSucceeding(repositoryPath, ['read-tree', commit], {});
  }

  /**
   * Lists the paths the working tree adds, changes or deletes against a commit: exactly what
   * staging the whole working tree (`git add --all`, which honours `.gitignore`) and committing it
   * would change. It stages into a temporary index, so the clone's own index is never written.
   *
   * @param repositoryPath - the scratch clone.
   * @param commit - the commit compared against, by full hash.
   * @returns the repo-relative paths, `/`-separated, each once, in ordinal order; a rename is a
   *   deleted and an added path.
   * @throws GitCommandFailedException when git cannot run, there is no such commit, or the list is
   *   longer than the kept output.
   */
  async listChangedPaths(repositoryPath: string, commit: string): Promise<readonly string[]> {
    return this.stageWorkingTree(repositoryPath, commit, async (environment) => {
      const gitArguments = ['diff', '--cached', '--name-only', '--no-renames', '-z', commit];
      const outcome = await this.commands.runGitList(repositoryPath, gitArguments, environment);
      this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
      if (outcome.isOutputCut) {
        throw new GitCommandFailedException(
          repositoryPath,
          gitArguments,
          'its output was too long',
        );
      }
      return outcome.stdout
        .split('\0')
        .filter((path) => path !== '')
        .sort();
    });
  }

  /**
   * Lists the lines one commit adds over another in the files under a directory: the files the newer
   * commit adds or modifies there, each read through its own zero-context diff, so no path is ever
   * parsed out of a patch header (where git quotes or pads unusual names).
   *
   * @param repositoryPath - the scratch clone.
   * @param from - the older commit, by full hash.
   * @param to - the newer commit, by full hash.
   * @param directory - the repo-relative directory, taken literally, such as `.github`.
   * @returns every added line, files in ordinal order and lines in file order; a deleted file adds
   *   nothing, and a binary file is skipped, as git shows no lines for it.
   * @throws GitCommandFailedException when git cannot run, a commit is missing, or the path list or
   *   one file's diff is longer than the kept output.
   */
  async listAddedLines(
    repositoryPath: string,
    from: string,
    to: string,
    directory: string,
  ): Promise<readonly IAddedLine[]> {
    const listArguments = [
      'diff',
      ...plainDiffOptions,
      '--name-only',
      '--diff-filter=AM',
      '-z',
      from,
      to,
      '--',
      `:(literal)${directory}`,
    ];
    const paths = (await this.readWhole(repositoryPath, listArguments))
      .split('\0')
      .filter((path) => path !== '')
      .sort();
    const fileLines = await Promise.all(
      paths.map(async (path) => {
        const diffArguments = ['diff', ...plainDiffOptions, '--unified=0', from, to, '--'];
        const diff = await this.readWhole(repositoryPath, [...diffArguments, `:(literal)${path}`]);
        return readAddedLines(path, diff);
      }),
    );
    return fileLines.flat();
  }

  /**
   * Runs a git command that must succeed and reads its whole output, under the file limit.
   *
   * @param repositoryPath - the scratch clone.
   * @param gitArguments - the subcommand and its arguments.
   * @returns stdout, untrimmed.
   * @throws GitCommandFailedException when git fails or its output was cut.
   */
  private async readWhole(
    repositoryPath: string,
    gitArguments: readonly string[],
  ): Promise<string> {
    const outcome = await this.commands.readFile(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitCommandFailedException(repositoryPath, gitArguments, 'its output was too long');
    }
    return outcome.stdout;
  }

  /**
   * Writes the tree that staging the whole working tree would commit into a directory: the files
   * {@link listChangedPaths} compares, and no ignored or other untracked-and-ignored file, so the
   * copy matches a commit's tree written by `GitRepositoryService.archiveRevision`. The clone's own
   * index is never written.
   *
   * @param repositoryPath - the scratch clone.
   * @param commit - the commit whose tracked paths stay tracked, by full hash.
   * @param targetDirectory - where the files are written; it need not exist.
   * @returns once every file is written.
   * @throws GitCommandFailedException when git cannot run or there is no such commit.
   */
  async archiveWorkingTree(
    repositoryPath: string,
    commit: string,
    targetDirectory: string,
  ): Promise<void> {
    const prefix = resolve(targetDirectory).replaceAll('\\', '/').replace(/\/?$/, '/');
    await this.stageWorkingTree(repositoryPath, commit, (environment) =>
      this.commands.runSucceeding(
        repositoryPath,
        ['checkout-index', '--all', `--prefix=${prefix}`],
        environment,
      ),
    );
  }

  /**
   * Commits the tree that staging the whole working tree over a commit would give, as that
   * commit's only child: exactly the tree {@link listChangedPaths} and {@link archiveWorkingTree}
   * read, so the commit's change is what they report. No branch moves and the clone's own index is
   * never written.
   *
   * @param repositoryPath - the scratch clone.
   * @param parent - the commit staged over and made the only parent, by full hash.
   * @param message - the commit message and its trailers.
   * @param author - who the commit records as its author; the committer stays the fixed identity.
   * @returns the new commit. A working tree equal to the parent's still commits, empty, so a record
   *   carried in the message is never skipped.
   * @throws GitCommandFailedException when git cannot run or there is no such commit.
   * @remarks `commit-tree` runs no hooks, so the commit is the same on every machine (ON-35, P3).
   */
  async commitWorkingTree(
    repositoryPath: string,
    parent: string,
    message: IGitCommitMessage,
    author: IGitIdentity,
  ): Promise<string> {
    return this.stageWorkingTree(repositoryPath, parent, async (environment) => {
      const tree = await this.readOutput(repositoryPath, ['write-tree'], environment);
      const commitArguments = ['commit-tree', tree, '-p', parent];
      return this.readOutput(
        repositoryPath,
        [...commitArguments, '-m', this.commands.formatCommitMessage(message)],
        { ...environment, GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email },
      );
    });
  }

  /**
   * Runs a git command that must succeed and reads its one-line output.
   *
   * @param repositoryPath - the scratch clone.
   * @param gitArguments - the subcommand and its arguments.
   * @param environment - the variables it needs, such as the temporary index.
   * @returns stdout, trimmed.
   * @throws GitCommandFailedException when git fails.
   */
  private async readOutput(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Promise<string> {
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, environment);
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Stages the whole working tree (`git add --all`, which honours `.gitignore`) over a commit into
   * a temporary index, and reads it.
   *
   * @param repositoryPath - the scratch clone.
   * @param commit - the commit read into the index first, so its tracked paths stay tracked.
   * @param read - what to run against the temporary index, given the environment that selects it.
   * @returns what `read` returns; the temporary index is deleted afterwards.
   */
  private async stageWorkingTree<T>(
    repositoryPath: string,
    commit: string,
    read: (environment: Readonly<Record<string, string>>) => Promise<T>,
  ): Promise<T> {
    const indexDirectory = await mkdtemp(join(tmpdir(), 'stainlex-git-index-'));
    const environment = { GIT_INDEX_FILE: join(indexDirectory, 'index') };
    try {
      await this.commands.runSucceeding(repositoryPath, ['read-tree', commit], environment);
      await this.commands.runSucceeding(repositoryPath, ['add', '--all'], environment);
      return await read(environment);
    } finally {
      await rm(indexDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Runs one quiet fetch from a local repository into the clone.
   *
   * @param repositoryPath - the scratch clone.
   * @param sourcePath - the repository read, marked safe for this command.
   * @param fetchArguments - the options, the source and the refspec.
   * @returns once the fetch succeeded.
   */
  private fetch(
    repositoryPath: string,
    sourcePath: string,
    fetchArguments: readonly string[],
  ): Promise<void> {
    const safeSource = `safe.directory=${resolve(sourcePath).replaceAll('\\', '/')}`;
    return this.commands.runSucceeding(
      repositoryPath,
      ['-c', safeSource, 'fetch', '--quiet', '--no-tags', ...fetchArguments],
      {},
    );
  }
}
