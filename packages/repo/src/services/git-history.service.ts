import { gitFileLimitChars } from '../constants/git-command-limits.constant.js';
import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import { GitFileTooLongException } from '../exceptions/git-file-too-long.exception.js';
import { RevisionNotFoundException } from '../exceptions/revision-not-found.exception.js';
import type { IGitTrailer } from '../interfaces/i-git-trailer.js';
import type { IWorkingTreeStatus } from '../interfaces/i-working-tree-status.js';
import type { GitCommandService } from './git-command.service.js';

/**
 * The environment of a read in the user's working tree that must write nothing: no optional lock
 * (so the index is never refreshed) and no fsmonitor hook from the repository's config.
 */
const noOptionalWritesEnvironment: Readonly<Record<string, string>> = {
  GIT_OPTIONAL_LOCKS: '0',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'core.fsmonitor',
  GIT_CONFIG_VALUE_0: 'false',
};

/** The exit code of `git cat-file` for a path the tree does not hold. */
const pathMissingExitCode = 128;

/**
 * Reads a repository's history: resolves revisions, finds trailers on a first-parent chain, merge
 * bases and the commits after a base (F37's trailer queue and conflict review). It never writes.
 *
 * @remarks
 * Reached through `GitRepositoryService.history`, which shares its isolated command runner.
 */
export class GitHistoryService {
  /**
   * @param commands - runs each git command, isolated and with the fixed options.
   */
  constructor(private readonly commands: GitCommandService) {}

  /**
   * Resolves a revision to the commit it names.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - a tag, a branch, a commit or any other revision git accepts.
   * @returns the full commit hash; a tag is followed to the commit it points at.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   */
  async resolveRevision(repositoryPath: string, revision: string): Promise<string> {
    const commit = await this.commands.findCommit(repositoryPath, revision);
    if (commit === null) {
      throw new RevisionNotFoundException(repositoryPath, revision);
    }
    return commit;
  }

  /**
   * Finds the newest commit on a revision's first-parent chain whose message has a trailer.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - where the walk starts.
   * @param trailerKey - the trailer's key; it must hold no regular-expression character but `-`.
   * @returns the commit's full hash, or `null` when no first-parent commit has a line starting
   *   `<key>: `.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async findNewestTrailerCommit(
    repositoryPath: string,
    revision: string,
    trailerKey: string,
  ): Promise<string | null> {
    const commit = await this.readNewestWithTrailer(repositoryPath, revision, trailerKey, '%H');
    return commit === '' ? null : commit;
  }

  /**
   * Finds the newest value of a trailer on a revision's first-parent chain.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - where the walk starts.
   * @param trailerKey - the trailer's key; it must hold no regular-expression character but `-`.
   * @returns the trailer's value on the newest first-parent commit whose message has a line starting
   *   `<key>: `, or `null` when none has. Commits reached only through a merge's second parent are
   *   never read.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async findNewestTrailerValue(
    repositoryPath: string,
    revision: string,
    trailerKey: string,
  ): Promise<string | null> {
    const printed = await this.readNewestWithTrailer(
      repositoryPath,
      revision,
      trailerKey,
      `%(trailers:key=${trailerKey},valueonly)`,
    );
    const [value = ''] = printed.split(/\r?\n/);
    return value === '' ? null : value;
  }

  /**
   * Finds the best common ancestor of two revisions.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - one revision.
   * @param otherRevision - the other revision.
   * @returns the merge base's full hash, or `null` when the two share no history.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git fails for any other reason.
   */
  async findMergeBase(
    repositoryPath: string,
    revision: string,
    otherRevision: string,
  ): Promise<string | null> {
    const commits = await Promise.all([
      this.resolveRevision(repositoryPath, revision),
      this.resolveRevision(repositoryPath, otherRevision),
    ]);
    const gitArguments = ['merge-base', ...commits];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    const isUnrelated =
      outcome.exitCode === 1 && `${outcome.stdout}${outcome.stderr}`.trim() === '';
    if (isUnrelated && outcome.spawnError === null && !outcome.timedOut) {
      return null;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Lists the commits on a revision's first-parent chain that come after a base, oldest first.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the newest end of the chain.
   * @param base - the commit the list starts after; it and its ancestors are left out.
   * @returns the full hashes, oldest first; empty when `revision` is `base` or behind it.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run, or when the list is longer than the kept
   *   output: a cut list would drop its oldest commits, the ones that apply first.
   */
  async listCommitsAfter(
    repositoryPath: string,
    revision: string,
    base: string,
  ): Promise<readonly string[]> {
    const [tip, baseCommit] = await Promise.all([
      this.resolveRevision(repositoryPath, revision),
      this.resolveRevision(repositoryPath, base),
    ]);
    const gitArguments = ['rev-list', '--reverse', '--first-parent', tip, `^${baseCommit}`];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitCommandFailedException(
        repositoryPath,
        gitArguments,
        'it listed too many commits',
      );
    }
    return outcome.stdout.split(/\r?\n/).filter((line) => line !== '');
  }

  /**
   * Lists the commits of `head` that `git cherry` marks `+`: those whose change has no equal in
   * `upstream`, so they have not been integrated there.
   *
   * @param repositoryPath - the repository's working directory.
   * @param upstream - the branch the commits should have reached, such as the integrated branch.
   * @param head - the branch whose commits are checked, such as `generated`.
   * @returns the full hashes of the `+` commits, oldest first; empty when every commit of `head` is
   *   in `upstream` or has a patch-equal commit there.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run, or when the list is longer than the kept
   *   output.
   * @remarks
   * Both revisions are resolved to commits first, so a name that starts with `-` is never read as
   * an option. A `-` line (patch-equal to an upstream commit) is left out.
   */
  async listUnintegratedCommits(
    repositoryPath: string,
    upstream: string,
    head: string,
  ): Promise<readonly string[]> {
    const commits = await Promise.all([
      this.resolveRevision(repositoryPath, upstream),
      this.resolveRevision(repositoryPath, head),
    ]);
    const gitArguments = ['cherry', ...commits];
    const outcome = await this.commands.runGitList(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    this.assertListComplete(repositoryPath, gitArguments, outcome.isOutputCut);
    return outcome.stdout
      .split(/\r?\n/)
      .filter((line) => line.startsWith('+ '))
      .map((line) => line.slice(2).trim());
  }

  /**
   * Tells whether the repository is a shallow clone, whose oldest commits have parents it does not
   * hold (`git rev-parse --is-shallow-repository`), so a missing parent can be told apart from a
   * first commit, which has none.
   *
   * @param repositoryPath - the repository's working directory.
   * @returns `true` for a shallow clone, `false` for a full one.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   */
  async isShallow(repositoryPath: string): Promise<boolean> {
    const printed = await this.commands.readSucceeding(repositoryPath, [
      'rev-parse',
      '--is-shallow-repository',
    ]);
    return printed === 'true';
  }

  /**
   * Lists the names of the repository's tags.
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @returns the tag names, in git's sorted order; empty for a repository with none.
   * @throws GitCommandFailedException when git cannot run.
   */
  async listTags(repositoryPath: string): Promise<readonly string[]> {
    const printed = await this.commands.readSucceeding(repositoryPath, ['tag', '--list']);
    return printed.split(/\r?\n/).filter((line) => line !== '');
  }

  /**
   * Lists the names directly under the root of a revision's tree, from git's object store, so a
   * bare mirror with no working tree can be read.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, tag or branch whose tree is read.
   * @returns the file and directory names at the root, in git's order.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async listRootEntries(repositoryPath: string, revision: string): Promise<readonly string[]> {
    const commit = await this.resolveRevision(repositoryPath, revision);
    const printed = await this.commands.readSucceeding(repositoryPath, [
      'ls-tree',
      '--name-only',
      commit,
    ]);
    return printed.split(/\r?\n/).filter((line) => line !== '');
  }

  /**
   * Lists the names directly inside one directory of a revision's tree, from git's object store.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, tag or branch whose tree is read.
   * @param directory - the directory's POSIX path from the repository root, without a trailing slash.
   * @returns the names inside it, in git's order; empty when the tree has no such directory.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async listDirectoryEntries(
    repositoryPath: string,
    revision: string,
    directory: string,
  ): Promise<readonly string[]> {
    const commit = await this.resolveRevision(repositoryPath, revision);
    const printed = await this.commands.readSucceeding(repositoryPath, [
      'ls-tree',
      '--name-only',
      commit,
      `${directory}/`,
    ]);
    return printed
      .split(/\r?\n/)
      .filter((line) => line !== '')
      .map((line) => line.slice(directory.length + 1));
  }

  /**
   * Lists the repository's branches as full refs, read from its own ref store: nothing is fetched.
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @returns every `refs/heads/*` and `refs/remotes/<remote>/*` ref, sorted, without a remote's
   *   `HEAD`. A mirror holds its branches as heads and an ordinary clone holds the remote's as
   *   remote-tracking refs, so both are read.
   * @throws GitCommandFailedException when git cannot run, or `repositoryPath` is not itself a
   *   repository: git is told not to look in the directories above it, so a plain directory inside
   *   another repository is refused, not read as that repository.
   */
  async listBranchRefs(repositoryPath: string): Promise<readonly string[]> {
    const gitArguments = ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'];
    const outcome = await this.commands.runGitList(
      repositoryPath,
      gitArguments,
      this.commands.pinDiscovery(repositoryPath),
    );
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    this.assertListComplete(repositoryPath, gitArguments, outcome.isOutputCut);
    return outcome.stdout
      .trim()
      .split(/\r?\n/)
      .filter((line) => line !== '' && !line.endsWith('/HEAD'))
      .sort();
  }

  /**
   * Lists the commits one author wrote strictly after a time, on any branch, local or
   * remote-tracking.
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @param authorName - the author's exact name; a name that only contains it does not match.
   * @param afterMs - the instant in milliseconds since the epoch; a commit authored at that second or
   *   earlier is left out.
   * @returns the full hash of every commit that passes the checks below, newest first by committer
   *   date; empty when there is none.
   * @throws GitCommandFailedException when git cannot run or the list is longer than the list limit.
   * @remarks
   * - `--since` bounds the log by committer date to what came after the freeze, so the output is
   *   only the commits written since, never a mature repository's whole bot history. It is read as a
   *   list, so a list longer than the limit fails instead of being cut short.
   * - No count limit is set: a commit authored before the time but re-committed after it (a rebase
   *   or cherry-pick) can be listed ahead of a genuine one, and stopping at the first line would
   *   then miss the genuine one.
   * - The author date is read, not the committer date, because a cherry-pick keeps the first and
   *   moves the second: an old bot commit copied onto another branch after the freeze is not the bot
   *   writing. The committer date is never earlier than the author date, so `--since` never drops a
   *   commit the author date would keep; the exact name and the author date are checked here on
   *   each line. Git's own `--author` filter only narrows the log (as a fixed string). Git records
   *   whole seconds.
   */
  async listAuthoredCommitsAfter(
    repositoryPath: string,
    authorName: string,
    afterMs: number,
  ): Promise<readonly string[]> {
    const gitArguments = [
      'log',
      '--branches',
      '--remotes',
      '--fixed-strings',
      `--since=${String(Math.floor(afterMs / 1000))}`,
      `--author=${authorName}`,
      '--format=%H%x09%an%x09%at',
    ];
    const outcome = await this.commands.runGitList(
      repositoryPath,
      gitArguments,
      this.commands.pinDiscovery(repositoryPath),
    );
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    this.assertListComplete(repositoryPath, gitArguments, outcome.isOutputCut);
    return outcome.stdout
      .split(/\r?\n/)
      .map((line) => line.split('\t'))
      .filter(([, name, seconds]) => name === authorName && Number(seconds) * 1000 > afterMs)
      .map(([hash = '']) => hash);
  }

  /**
   * Reads the checked-out branch and whether the working tree has changes, without writing to the
   * repository.
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @returns the branch and the dirty flag; a bare repository is never dirty.
   * @throws GitCommandFailedException when git cannot run, or `repositoryPath` is not itself a
   *   repository (git is told not to look in the directories above it).
   * @remarks
   * - `GIT_OPTIONAL_LOCKS=0` stops git from refreshing the user's index, the one write it would
   *   otherwise make, and `core.fsmonitor=false` stops a repository-configured fsmonitor hook
   *   from running.
   * - Changes are read with `git diff HEAD` (staged and unstaged) and `git ls-files --others`
   *   (untracked, not ignored), not `git status`, so that a line-ending difference is not a change:
   *   every command here pins `core.autocrlf=false`, so a Windows clone checked out with CRLF
   *   would otherwise look modified from end to end.
   */
  async readWorkingTreeStatus(repositoryPath: string): Promise<IWorkingTreeStatus> {
    const pinned = this.commands.pinDiscovery(repositoryPath);
    const bareArguments = ['rev-parse', '--is-bare-repository'];
    const bareOutcome = await this.commands.runGit(repositoryPath, bareArguments, pinned);
    this.commands.assertSucceeded(repositoryPath, bareArguments, bareOutcome);
    const branch = await this.readCheckedOutBranch(repositoryPath, pinned);
    if (bareOutcome.stdout.trim() === 'true') {
      return { branch, isDirty: false };
    }
    const noLocks = { ...pinned, ...noOptionalWritesEnvironment };
    const hasChanges = await this.hasTrackedChanges(repositoryPath, noLocks);
    const untrackedArguments = ['ls-files', '--others', '--exclude-standard'];
    const untrackedOutcome = await this.commands.runGitList(
      repositoryPath,
      untrackedArguments,
      noLocks,
    );
    this.commands.assertSucceeded(repositoryPath, untrackedArguments, untrackedOutcome);
    this.assertListComplete(repositoryPath, untrackedArguments, untrackedOutcome.isOutputCut);
    return { branch, isDirty: hasChanges || untrackedOutcome.stdout.trim() !== '' };
  }

  /**
   * Reads the checked-out branch's short name.
   *
   * @param repositoryPath - the repository's working directory.
   * @param environment - the environment the command runs in.
   * @returns the name, or `null` for a detached `HEAD`.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async readCheckedOutBranch(
    repositoryPath: string,
    environment: Readonly<Record<string, string>>,
  ): Promise<string | null> {
    const gitArguments = ['symbolic-ref', '--quiet', '--short', 'HEAD'];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, environment);
    if (outcome.exitCode === 1 && outcome.spawnError === null) {
      return null;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Tells whether tracked files differ from `HEAD`, staged or not, ignoring line endings.
   *
   * @param repositoryPath - the repository's working directory.
   * @param environment - the environment the command runs in.
   * @returns `true` when git's `--quiet` diff exits `1`.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async hasTrackedChanges(
    repositoryPath: string,
    environment: Readonly<Record<string, string>>,
  ): Promise<boolean> {
    const gitArguments = ['diff', 'HEAD', '--ignore-cr-at-eol', '--quiet'];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, environment);
    if (outcome.exitCode === 1 && outcome.spawnError === null) {
      return true;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return false;
  }

  /**
   * Reads one file of a revision's tree from git's object store, so a bare mirror can be read.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, tag or branch whose tree is read.
   * @param filePath - the file's POSIX path from the repository root.
   * @returns the file's text, or `null` when the revision's tree has no file there (a directory is
   *   not a file).
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   * @throws GitFileTooLongException when the file is longer than {@link gitFileLimitChars}
   *   characters: it is read whole, never cut, and never under the list limit.
   */
  async readFileAt(
    repositoryPath: string,
    revision: string,
    filePath: string,
  ): Promise<string | null> {
    const commit = await this.resolveRevision(repositoryPath, revision);
    const typeArguments = ['cat-file', '-t', `${commit}:${filePath}`];
    const typeOutcome = await this.commands.runGit(repositoryPath, typeArguments, {});
    if (
      typeOutcome.spawnError === null &&
      !typeOutcome.timedOut &&
      typeOutcome.exitCode === pathMissingExitCode
    ) {
      return null;
    }
    this.commands.assertSucceeded(repositoryPath, typeArguments, typeOutcome);
    if (typeOutcome.stdout.trim() !== 'blob') {
      return null;
    }
    const gitArguments = ['cat-file', 'blob', `${commit}:${filePath}`];
    const outcome = await this.commands.readFile(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitFileTooLongException(
        repositoryPath,
        `${revision}:${filePath}`,
        gitFileLimitChars,
      );
    }
    return outcome.stdout;
  }

  /**
   * Reads the trailers that end a commit's message.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, branch or other revision to read.
   * @returns its trailers in message order (continuation lines unfolded), empty when it has none.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readTrailers(repositoryPath: string, revision: string): Promise<readonly IGitTrailer[]> {
    const commit = await this.resolveRevision(repositoryPath, revision);
    const printed = await this.commands.readSucceeding(repositoryPath, [
      'log',
      '-1',
      '--format=%(trailers:only,unfold)',
      commit,
    ]);
    return printed
      .split(/\r?\n/)
      .filter((line) => line.includes(':'))
      .map((line) => {
        const separator = line.indexOf(':');
        return { key: line.slice(0, separator), value: line.slice(separator + 1).trim() };
      });
  }

  /**
   * Prints the newest first-parent commit of a revision whose message has a line starting
   * `<key>: `, in a `git log` format.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - where the walk starts.
   * @param trailerKey - the trailer's key.
   * @param format - the `--format` to print it with.
   * @returns what git printed, trimmed; empty when no commit matches.
   */
  private async readNewestWithTrailer(
    repositoryPath: string,
    revision: string,
    trailerKey: string,
    format: string,
  ): Promise<string> {
    const tip = await this.resolveRevision(repositoryPath, revision);
    return this.commands.readSucceeding(repositoryPath, [
      'log',
      '--first-parent',
      '--max-count=1',
      `--grep=^${trailerKey}: `,
      `--format=${format}`,
      tip,
    ]);
  }

  /**
   * Fails when git's output was cut, because a cut list or file would be silently incomplete.
   *
   * @param repositoryPath - the repository it ran in.
   * @param gitArguments - the subcommand and its arguments, for the message.
   * @param isOutputCut - whether the runner cut the output.
   * @throws GitCommandFailedException when it was cut.
   */
  private assertListComplete(
    repositoryPath: string,
    gitArguments: readonly string[],
    isOutputCut: boolean,
  ): void {
    if (isOutputCut) {
      throw new GitCommandFailedException(repositoryPath, gitArguments, 'its output was too long');
    }
  }
}
