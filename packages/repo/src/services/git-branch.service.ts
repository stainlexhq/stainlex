import { isAbsolute, resolve } from 'node:path';

import type { IProcessRunner } from '@stainlex/writer-kit';

import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import { RemoteBranchRewoundException } from '../exceptions/remote-branch-rewound.exception.js';
import type { IBranchCommit } from '../interfaces/i-branch-commit.js';
import type { IBranchTip } from '../interfaces/i-branch-tip.js';
import type { IBranchUpdate } from '../interfaces/i-branch-update.js';
import type { ICommitTrailerValue } from '../interfaces/i-commit-trailer-value.js';
import type { IGitCommitMessage } from '../interfaces/i-git-commit-message.js';
import { GitCommandService } from './git-command.service.js';
import { ScratchWorktreeService } from './scratch-worktree.service.js';

/**
 * The branch operations a conflict review needs beyond `GitRepositoryService` (F37, M6 design
 * §3.2.3.3–4): branch tips and ancestry, the `-s ours` merge commit a review branch starts at,
 * compare-and-swap branch updates, and deleting a remote branch.
 *
 * @remarks
 * Nothing here forces. A local branch is created, moved or deleted only from the tip the caller
 * expects, in one ref transaction with the user's hooks suppressed (ON-35). A remote branch is
 * deleted only with a lease on the tip that was read (`--force-with-lease=<ref>:<tip> --delete`, a
 * compare-and-swap, never a blind force), never overwritten: the review branches are deleted and
 * recreated, never force-pushed. The user's checkout, index and `HEAD` are never read or written.
 */
export class GitBranchService {
  /** Runs each git command, isolated and with the fixed options. */
  private readonly commands: GitCommandService;

  /** Makes the ref transactions. */
  private readonly scratchWorktrees: ScratchWorktreeService;

  /**
   * @param runner - runs each git command.
   * @param gitExecutable - the git to run: `git` from `PATH`, or an absolute path.
   */
  constructor(runner: IProcessRunner, gitExecutable: string) {
    this.commands = new GitCommandService(runner, gitExecutable);
    this.scratchWorktrees = new ScratchWorktreeService(this.commands);
  }

  /**
   * Looks a ref up as a commit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param ref - the full ref, such as `refs/heads/next` or `refs/remotes/origin/next`.
   * @returns the commit it points at, or `null` when there is no such ref.
   * @throws GitCommandFailedException when git cannot run.
   */
  findTip(repositoryPath: string, ref: string): Promise<string | null> {
    return this.commands.findCommit(repositoryPath, ref);
  }

  /**
   * Tells whether one commit is an ancestor of another, or the same commit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param ancestor - the commit that may be contained.
   * @param descendant - the commit that may contain it.
   * @returns whether `descendant`'s history holds `ancestor`.
   * @throws GitCommandFailedException when git fails for a reason other than "not an ancestor".
   */
  async isAncestor(repositoryPath: string, ancestor: string, descendant: string): Promise<boolean> {
    const gitArguments = ['merge-base', '--is-ancestor', ancestor, descendant];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    if (outcome.spawnError === null && !outcome.timedOut && outcome.exitCode === 1) {
      return false;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return true;
  }

  /**
   * Makes a merge commit that keeps its first parent's tree: what `git merge -s ours` records,
   * made with `commit-tree` so the first parent is fixed by construction and a second parent that
   * is already an ancestor still gives a merge.
   *
   * @param repositoryPath - the repository's working directory.
   * @param firstParent - the commit whose tree the merge keeps.
   * @param secondParent - the commit merged in.
   * @param message - the commit message and its trailers.
   * @returns the new commit; no branch moves.
   * @throws GitCommandFailedException when git cannot run or a parent is not a commit.
   * @remarks `commit-tree` runs no hooks, so the commit is the same on every machine (ON-35, P3).
   */
  commitMerge(
    repositoryPath: string,
    firstParent: string,
    secondParent: string,
    message: IGitCommitMessage,
  ): Promise<string> {
    return this.commands.readSucceeding(repositoryPath, [
      'commit-tree',
      `${firstParent}^{tree}`,
      '-p',
      firstParent,
      '-p',
      secondParent,
      '-m',
      this.commands.formatCommitMessage(message),
    ]);
  }

  /**
   * Makes a one-parent commit with another commit's tree, so its own change is exactly
   * `diff(parent, source)`: a config branch's own custom code, ready to be cherry-picked.
   *
   * @param repositoryPath - the repository's working directory.
   * @param source - the commit whose tree the new commit has.
   * @param parent - the commit's only parent.
   * @param message - the commit message and its trailers.
   * @returns the new commit; no branch moves.
   * @throws GitCommandFailedException when git cannot run or either is not a commit.
   * @remarks `commit-tree` runs no hooks, so the commit is the same on every machine (ON-35, P3).
   */
  commitSnapshot(
    repositoryPath: string,
    source: string,
    parent: string,
    message: IGitCommitMessage,
  ): Promise<string> {
    return this.commands.readSucceeding(repositoryPath, [
      'commit-tree',
      `${source}^{tree}`,
      '-p',
      parent,
      '-m',
      this.commands.formatCommitMessage(message),
    ]);
  }

  /**
   * Tells whether git accepts a name as a branch name (`git check-ref-format --branch`).
   *
   * @param repositoryPath - the repository's working directory.
   * @param name - the name to check.
   * @returns whether git accepts it.
   * @throws GitCommandFailedException when git cannot run.
   */
  async isValidBranchName(repositoryPath: string, name: string): Promise<boolean> {
    const outcome = await this.commands.runGit(
      repositoryPath,
      ['check-ref-format', '--branch', name],
      {},
    );
    if (outcome.spawnError !== null || outcome.timedOut) {
      this.commands.assertSucceeded(
        repositoryPath,
        ['check-ref-format', '--branch', name],
        outcome,
      );
    }
    return outcome.exitCode === 0 && outcome.stdout.trim() === name;
  }

  /**
   * Lists the value of every keyed line (`<key>: value`) in the message of every commit a revision
   * reaches, through all parents, joining each line's continuation lines onto its value.
   *
   * @remarks
   * It fails closed, so a record that git would not parse as a trailer is still found:
   * - The key counts anywhere on a line, in any case, wherever the line stands in the message: at
   *   its start, indented (the message `git merge --squash` writes), mid-message (a forge squash
   *   body), or behind a list or quote marker (`* `, `> `). It must not follow a letter, a digit or
   *   `-`, and any whitespace (JS `\s`, so NBSP and U+3000 too) may stand around it and the colon.
   *   A prose mention such as "the `<key>: <B>` record" therefore counts as naming `<B>`.
   * - Lines split on `\r\n`, `\r` or `\n`.
   * - Every non-blank line directly after a keyed line and indented deeper than it is a
   *   continuation, joined onto the value with one space (as git's `unfold`).
   * - The grep matches the bare key, a superset of the lines read, and is pinned to
   *   `--basic-regexp`, `--regexp-ignore-case` and `--encoding=UTF-8`, so a repository's
   *   `grep.patternType` or `i18n.logOutputEncoding` cannot change what matches.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - where the walk starts.
   * @param trailerKey - the trailer's key; it must hold no regular-expression character but `-`.
   * @returns each value with its commit, newest commit first and in message order within a commit;
   *   a keyed line with no value even after joining gives `''`.
   * @throws GitCommandFailedException when git cannot run, or the list is longer than the kept output.
   */
  async listTrailerValues(
    repositoryPath: string,
    revision: string,
    trailerKey: string,
  ): Promise<readonly ICommitTrailerValue[]> {
    const gitArguments = [
      'log',
      '--encoding=UTF-8',
      '--basic-regexp',
      '--regexp-ignore-case',
      `--grep=${trailerKey}`,
      '--format=%x00%H%n%B',
      revision,
    ];
    const outcome = await this.commands.runGitList(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitCommandFailedException(
        repositoryPath,
        gitArguments,
        'it listed too many commits',
      );
    }
    const keyedLine = new RegExp(`(?<![A-Za-z0-9-])${trailerKey}\\s*:(.*)$`, 'i');
    return outcome.stdout
      .split('\0')
      .slice(1)
      .flatMap((entry) => this.readTrailerValues(entry, keyedLine));
  }

  /**
   * Reads the keyed lines of one commit's `%H%n%B` entry, joining each one's continuation lines.
   *
   * @param entry - the commit's hash, then its message.
   * @param keyedLine - matches a keyed line; its first group is the text after the colon.
   * @returns each value with the commit, in message order.
   */
  private readTrailerValues(entry: string, keyedLine: RegExp): ICommitTrailerValue[] {
    const [commit = '', ...lines] = entry.split(/\r\n|\r|\n/);
    const indentOf = (line: string): number => line.length - line.trimStart().length;
    return lines.flatMap((line, index) => {
      const firstPart = keyedLine.exec(line)?.[1];
      if (firstPart === undefined) {
        return [];
      }
      const following = lines.slice(index + 1);
      const end = following.findIndex(
        (later) => later.trim() === '' || indentOf(later) <= indentOf(line),
      );
      const continuation = end === -1 ? following : following.slice(0, end);
      const value = [firstPart, ...continuation]
        .map((part) => part.trim())
        .join(' ')
        .trim();
      return [{ commit, value }];
    });
  }

  /**
   * Tells whether every commit a branch holds beyond a base is on the branch's first-parent chain:
   * nothing was merged into it from elsewhere since the base (merging the base itself is fine).
   *
   * @param repositoryPath - the repository's working directory.
   * @param base - the commit the branch grew from.
   * @param tip - the branch's tip.
   * @returns whether `rev-list tip ^base` and `rev-list --first-parent tip ^base` count the same.
   * @throws GitCommandFailedException when git cannot run or either is not a commit.
   */
  async isLinearSince(repositoryPath: string, base: string, tip: string): Promise<boolean> {
    const count = (options: readonly string[]): Promise<string> =>
      this.commands.readSucceeding(repositoryPath, [
        'rev-list',
        '--count',
        ...options,
        tip,
        `^${base}`,
      ]);
    const [all, firstParent] = await Promise.all([count([]), count(['--first-parent'])]);
    return all === firstParent;
  }

  /**
   * Lists the commits one revision holds that another does not, merges included.
   *
   * @param repositoryPath - the repository's working directory.
   * @param tip - the revision whose commits are listed, such as the release branch's tip.
   * @param excluded - the revision whose history is left out, such as `next`'s tip.
   * @returns each commit with its parents and subject, newest first in git's order; empty when
   *   `excluded` contains `tip`.
   * @throws GitCommandFailedException when git cannot run, either is not a commit, or the list is
   *   longer than the kept output: a cut list would hide commits.
   */
  async listCommitsMissingFrom(
    repositoryPath: string,
    tip: string,
    excluded: string,
  ): Promise<readonly IBranchCommit[]> {
    const gitArguments = ['log', '--format=%H%x09%P%x09%s', tip, `^${excluded}`, '--'];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitCommandFailedException(
        repositoryPath,
        gitArguments,
        'it listed too many commits',
      );
    }
    return outcome.stdout
      .split(/\r?\n/)
      .filter((line) => line !== '')
      .map((line) => {
        const [commit = '', parents = '', ...subject] = line.split('\t');
        return {
          commit,
          parents: parents.split(' ').filter((hash) => hash !== ''),
          subject: subject.join('\t'),
        };
      });
  }

  /**
   * Creates, moves and deletes local branches in one compare-and-swap transaction (see
   * {@link ScratchWorktreeService.updateBranches}).
   *
   * @param repositoryPath - the repository's working directory.
   * @param updates - each branch, the tip it must be at, and its new tip.
   * @returns once every update is made.
   * @throws GitCommandFailedException when a branch is checked out, exists or has moved: nothing
   *   changes.
   */
  updateBranches(repositoryPath: string, updates: readonly IBranchUpdate[]): Promise<void> {
    return this.scratchWorktrees.updateBranches(repositoryPath, updates);
  }

  /**
   * Brings remote-tracking refs up to the remote's own tips for a few branches, without a full
   * fetch: a branch the remote no longer has loses its stale tracking ref, and one it has moved is
   * fetched into its tracking ref, fast-forward only (a remote that rewound it fails the fetch).
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branches - the branch names whose tracking refs exist.
   * @returns once each tracking ref matches the remote, or is gone with it.
   * @throws RemoteBranchRewoundException when the remote rewound a branch (a force-push).
   * @throws GitCommandFailedException when git cannot run or the fetch fails otherwise.
   */
  async syncRemoteTrackingBranches(
    repositoryPath: string,
    remote: string,
    branches: readonly IBranchTip[],
  ): Promise<void> {
    for (const { branch, tip } of branches) {
      const remoteTip = await this.readRemoteTip(repositoryPath, remote, branch);
      if (remoteTip === null) {
        await this.dropRemoteTrackingBranch(repositoryPath, remote, branch);
      } else if (remoteTip !== tip) {
        await this.fetchFastForward(repositoryPath, remote, branch);
      }
    }
  }

  /**
   * Deletes branches on a remote, each only if the remote still has it at the tip that was read:
   * `push --force-with-lease=<ref>:<tip> --delete`, a compare-and-swap delete that never overwrites
   * and never deletes a newer tip. One the remote no longer has (a forge that deletes a merged
   * review's branches) counts as deleted, and its stale remote-tracking ref is dropped.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branches - each branch, by name, with the tip it was read at.
   * @returns once each is deleted or found already gone.
   * @throws GitCommandFailedException when git cannot run, the remote refuses, or the branch moved
   *   since it was read: it is never skipped silently, and the lease refuses a move in a race.
   */
  async deleteRemoteBranches(
    repositoryPath: string,
    remote: string,
    branches: readonly IBranchTip[],
  ): Promise<void> {
    for (const { branch, tip } of branches) {
      const ref = `refs/heads/${branch}`;
      const remoteTip = await this.readRemoteTip(repositoryPath, remote, branch);
      if (remoteTip === null) {
        await this.dropRemoteTrackingBranch(repositoryPath, remote, branch);
        continue;
      }
      const gitArguments = ['push', `--force-with-lease=${ref}:${tip}`, remote, '--delete', ref];
      if (remoteTip !== tip) {
        throw new GitCommandFailedException(
          repositoryPath,
          gitArguments,
          `'${branch}' on ${remote} moved to ${remoteTip} after this run read ${tip}; fetch and run again`,
        );
      }
      await this.commands.runSucceeding(repositoryPath, gitArguments, {});
    }
  }

  /**
   * Deletes one branch on a remote only when the remote has it at the tip given, read live first:
   * a plain `push --atomic <remote> --delete <ref>`, with no `--force` and no lease. A branch at any
   * other tip, or gone, is left as it is.
   *
   * @remarks
   * The read and the delete are two commands, so a push to the branch that lands between the live
   * `ls-remote` read and the delete is deleted with the branch. This is accepted because stainlex
   * never sends `--force-with-lease` here, and the one caller deletes stainlex's own adoption
   * branch (`stainlex/adopt`, task 626 I-3).
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name or URL.
   * @param expected - the branch, by name, and the tip it must be at.
   * @returns whether it was deleted.
   * @throws GitCommandFailedException when git cannot run or the remote refuses.
   */
  async deleteRemoteBranchAtTip(
    repositoryPath: string,
    remote: string,
    expected: IBranchTip,
  ): Promise<boolean> {
    const { branch, tip } = expected;
    if ((await this.readRemoteTip(repositoryPath, remote, branch)) !== tip) {
      return false;
    }
    await this.commands.runSucceeding(
      repositoryPath,
      ['push', '--atomic', remote, '--delete', `refs/heads/${branch}`],
      {},
    );
    return true;
  }

  /**
   * Reads where `git push <remote>` would push: `git remote get-url --push`, which returns the
   * `pushurl` when one is set and the `url` otherwise, with `insteadOf` and `pushInsteadOf` applied.
   * A local relative path is resolved as git resolves it, against the working tree's top level (or
   * the git directory of a bare repository), so it can be pushed to from another directory.
   *
   * @param repositoryPath - the repository whose remote is read.
   * @param remote - the remote's name.
   * @returns the push target, or `null` when there is no such remote.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   */
  async readPushTarget(repositoryPath: string, remote: string): Promise<string | null> {
    const gitArguments = ['remote', 'get-url', '--push', remote];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    if (outcome.spawnError === null && outcome.exitCode === 2) {
      return null;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    const target = outcome.stdout.trim();
    const isLocalRelative =
      !target.includes('://') && !isAbsolute(target) && !/^[^/\\]+:/u.test(target);
    if (!isLocalRelative) {
      return target;
    }
    const topLevel = await this.commands.runGit(
      repositoryPath,
      ['rev-parse', '--show-toplevel'],
      {},
    );
    const base =
      topLevel.exitCode === 0
        ? topLevel.stdout.trim()
        : await this.commands.readSucceeding(repositoryPath, ['rev-parse', '--absolute-git-dir']);
    return resolve(base, target);
  }

  /**
   * Fetches one branch into its remote-tracking ref with a refspec that has no `+`, so the ref only
   * ever fast-forwards.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branch - the branch's name.
   * @throws RemoteBranchRewoundException when git rejects the update as a non-fast-forward: the
   *   remote's branch no longer contains the commit the tracking ref holds (ON-45).
   * @throws GitCommandFailedException when the fetch fails for any other reason.
   */
  private async fetchFastForward(
    repositoryPath: string,
    remote: string,
    branch: string,
  ): Promise<void> {
    const refspec = `refs/heads/${branch}:refs/remotes/${remote}/${branch}`;
    const gitArguments = ['fetch', remote, refspec];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    if (outcome.exitCode !== 0 && outcome.stderr.includes('(non-fast-forward)')) {
      throw new RemoteBranchRewoundException(repositoryPath, remote, branch);
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
  }

  /**
   * Reads where a remote has a branch now, with `ls-remote`: unlike a remote-tracking ref, never
   * stale after the remote deleted the branch, and it fetches no object.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branch - the branch's name.
   * @returns its tip, or `null` when the remote has no such branch.
   * @throws GitCommandFailedException when git cannot run or the remote cannot be read.
   */
  async readRemoteTip(
    repositoryPath: string,
    remote: string,
    branch: string,
  ): Promise<string | null> {
    const listed = await this.commands.readSucceeding(repositoryPath, [
      'ls-remote',
      remote,
      `refs/heads/${branch}`,
    ]);
    const [remoteTip = ''] = listed.split(/\s/);
    return remoteTip === '' ? null : remoteTip;
  }

  /**
   * Reads which branch a remote's `HEAD` names, with `ls-remote`: a clone's `origin/HEAD` may be
   * missing or stale.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @returns the default branch's name, or `null` when the remote names none, as an empty one does.
   * @throws GitCommandFailedException when git cannot run or the remote cannot be read.
   */
  async readRemoteDefaultBranch(repositoryPath: string, remote: string): Promise<string | null> {
    const listed = await this.commands.readSucceeding(repositoryPath, [
      'ls-remote',
      '--symref',
      remote,
      'HEAD',
    ]);
    return /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(listed)?.[1] ?? null;
  }

  /**
   * Drops the remote-tracking ref of a branch the remote no longer has.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branch - the branch's name.
   */
  private async dropRemoteTrackingBranch(
    repositoryPath: string,
    remote: string,
    branch: string,
  ): Promise<void> {
    await this.commands.runSucceeding(
      repositoryPath,
      ['branch', '--delete', '--remotes', `${remote}/${branch}`],
      {},
    );
  }
}
