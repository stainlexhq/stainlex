import { cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import type { IChildProcessOutcome, IProcessRunner } from '@stainlex/writer-kit';

import {
  breakingChangeBaselineTag,
  releaseBranchRemote,
} from '../constants/breaking-change-baseline.constant.js';
import { pushAttemptLimit } from '../constants/git-command-limits.constant.js';
import { RevertStatus } from '../enums/revert-status.enum.js';
import { PushRejectedException } from '../exceptions/push-rejected.exception.js';
import type { IBranchReset } from '../interfaces/i-branch-reset.js';
import type { ICherryPickOutcome } from '../interfaces/i-cherry-pick-outcome.js';
import type { ICherryPickRequest } from '../interfaces/i-cherry-pick-request.js';
import type { IHunkFingerprint } from '../interfaces/i-hunk-fingerprint.js';
import type { IPushOptions } from '../interfaces/i-push-options.js';
import type { IRevertOutcome } from '../interfaces/i-revert-outcome.js';
import type { IGitCommitMessage } from '../interfaces/i-git-commit-message.js';
import type { IScratchWorktree } from '../interfaces/i-scratch-worktree.js';
import { GitCloneService } from './git-clone.service.js';
import { GitCommandService } from './git-command.service.js';
import { GitConflictService } from './git-conflict.service.js';
import { GitHistoryService } from './git-history.service.js';
import { GitPatchService } from './git-patch.service.js';
import { GitPathHistoryService } from './git-path-history.service.js';
import { GitWorkingTreeService } from './git-working-tree.service.js';
import { ScratchWorktreeService } from './scratch-worktree.service.js';

/** Printed by `git push` on stderr, in the pinned locale, for a ref the remote refused or turned away. */
const pushRejectionPattern = /\[(?:remote )?rejected\]/;

/**
 * Reads a git repository: resolves revisions, finds the breaking-change baseline, writes a
 * revision's tree to a directory, and reads trailers and first-parent history through
 * {@link GitHistoryService} (`history`). It writes to the repository only through
 * `commitTree`, `cherryPick`, `fetch` and `pushFastForward`, and none of them can rewrite history: a
 * commit is added on top of a branch's tip and a push is fast-forward only (F37).
 *
 * @remarks
 * Every command runs through {@link GitCommandService}, which isolates its environment, pins line
 * endings, the locale and the identity, and marks the one repository safe.
 */
export class GitRepositoryService {
  /** Runs each git command, isolated and with the fixed options. */
  private readonly commands: GitCommandService;

  /** Fingerprints the hunks of a diff. */
  private readonly patches: GitPatchService;

  /** Makes the scratch worktree each branch write happens in. */
  private readonly scratchWorktrees: ScratchWorktreeService;

  /** Reads a pick's unmerged files and stages what a resolver settles them to. */
  private readonly conflicts: GitConflictService;

  /** Reads trailers, merge bases and first-parent history (F37's queue and conflict review). */
  readonly history: GitHistoryService;

  /** Dates commits, lists the commits that changed given paths, and names blobs (F46 adopt). */
  readonly pathHistory: GitPathHistoryService;

  /** Makes and prepares `adopt`'s scratch clone, which holds every ref of the user's repository (F46). */
  readonly clones: GitCloneService;

  /** Finds the working tree, reads whether git can restore files, and moves and removes them (M19 import). */
  readonly workingTree: GitWorkingTreeService;

  /**
   * @param runner - runs each git command.
   * @param gitExecutable - the git to run: `git` from `PATH`, or an absolute path.
   */
  constructor(runner: IProcessRunner, gitExecutable: string) {
    this.commands = new GitCommandService(runner, gitExecutable);
    this.scratchWorktrees = new ScratchWorktreeService(this.commands);
    this.conflicts = new GitConflictService(this.commands);
    this.patches = new GitPatchService(this.commands);
    this.history = new GitHistoryService(this.commands);
    this.pathHistory = new GitPathHistoryService(this.commands);
    this.clones = new GitCloneService(this.commands);
    this.workingTree = new GitWorkingTreeService(this.commands);
  }

  /**
   * Resolves a revision to the commit it names.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - a tag, a branch, a commit or any other revision git accepts.
   * @returns the full commit hash; a tag is followed to the commit it points at.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   */
  resolveRevision(repositoryPath: string, revision: string): Promise<string> {
    return this.history.resolveRevision(repositoryPath, revision);
  }

  /**
   * Finds the top-level directory of the repository a directory is in, so a caller that works in a
   * subdirectory can find the same place in a revision's archived tree.
   *
   * @param directory - any directory inside the repository's working tree.
   * @returns the working tree's root directory, as an absolute path.
   * @throws GitCommandFailedException when git cannot run or `directory` is not in a working tree.
   */
  async resolveTopLevel(directory: string): Promise<string> {
    return resolve(await this.commands.readSucceeding(directory, ['rev-parse', '--show-toplevel']));
  }

  /**
   * Writes a revision's tree, every tracked file as committed, to a directory.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the revision whose tree is written.
   * @param targetDirectory - where the files go; created when missing. A relative path is resolved
   *   against the current directory, never against `repositoryPath` where git runs. It should be
   *   empty: git refuses to overwrite a file already there, and that fails the command.
   * @returns once every file is written.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run or a file cannot be written.
   * @remarks
   * The tree is read into a temporary index outside the repository (`GIT_INDEX_FILE`) and checked
   * out from there with a path prefix, so the repository's own index, working tree and refs are left
   * untouched. `git archive` is not used because its tarball would need a second tool to unpack.
   */
  async archiveRevision(
    repositoryPath: string,
    revision: string,
    targetDirectory: string,
  ): Promise<void> {
    const commit = await this.resolveRevision(repositoryPath, revision);
    const indexDirectory = await mkdtemp(join(tmpdir(), 'stainlex-git-index-'));
    const indexEnvironment = { GIT_INDEX_FILE: join(indexDirectory, 'index') };
    const prefix = resolve(targetDirectory).replaceAll('\\', '/').replace(/\/?$/, '/');
    try {
      await this.commands.runSucceeding(repositoryPath, ['read-tree', commit], indexEnvironment);
      await this.commands.runSucceeding(
        repositoryPath,
        ['checkout-index', '--all', `--prefix=${prefix}`],
        indexEnvironment,
      );
    } finally {
      await rm(indexDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Finds the revision a new build's breaking changes are judged against (F41).
   *
   * @param repositoryPath - the SDK repository's working directory.
   * @param releaseBranch - the target's release branch, as the caller resolved it from
   *   `publish.release.branch`, else the `#branch` of `production_repo`, else `main` (F38).
   * @returns the commit of the `breaking-change-baseline` tag, else of the local release branch,
   *   else of `origin`'s copy of it (a CI checkout often has only that), else `null` for a
   *   repository with none of them, such as a new SDK.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   * @remarks
   * Each is looked up by its full ref name, so a branch named like the tag, or a tag named like the
   * branch, can never stand in for the other.
   */
  async findBaseline(repositoryPath: string, releaseBranch: string): Promise<string | null> {
    const [taggedCommit, localCommit, remoteCommit] = await Promise.all([
      this.commands.findCommit(repositoryPath, `refs/tags/${breakingChangeBaselineTag}`),
      this.commands.findCommit(repositoryPath, `refs/heads/${releaseBranch}`),
      this.commands.findCommit(
        repositoryPath,
        `refs/remotes/${releaseBranchRemote}/${releaseBranch}`,
      ),
    ]);
    return taggedCommit ?? localCommit ?? remoteCommit;
  }

  /**
   * Fetches a remote's branches into the repository's remote-tracking refs.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @returns once the fetch has finished.
   * @throws GitCommandFailedException when git cannot run or the fetch fails.
   */
  async fetch(repositoryPath: string, remote: string): Promise<void> {
    await this.commands.runSucceeding(repositoryPath, ['fetch', remote], {});
  }

  /**
   * Reads a remote's configured URL.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @returns the URL as configured (no `insteadOf` rewriting), or `null` when there is no such remote.
   * @throws GitCommandFailedException when git cannot run or `repositoryPath` is not a repository.
   */
  async readRemoteUrl(repositoryPath: string, remote: string): Promise<string | null> {
    const gitArguments = ['config', '--get', `remote.${remote}.url`];
    const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
    if (outcome.spawnError === null && outcome.exitCode === 1) {
      return null;
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Commits a directory's files on top of a local branch without touching the user's checkout.
   *
   * @param repositoryPath - the repository's working directory.
   * @param branch - the local branch that receives the commit, by name (no `refs/heads/`).
   * @param treeDirectory - the directory whose files become the branch's whole tree: tracked files
   *   it lacks are deleted, and a `.git` entry in it is skipped.
   * @param message - the commit message and its trailers.
   * @returns the new commit, or `null` when the tree equals the branch's tip and nothing was
   *   committed.
   * @throws RevisionNotFoundException when the repository has no such local branch.
   * @throws GitCommandFailedException when the branch is checked out in any working tree (moving it
   *   would desync that checkout), or when git cannot run.
   * @remarks
   * The commit is made in a scratch `git worktree`, detached at the branch's tip and removed
   * afterwards (also on failure), so the repository's own index and working tree are never read or
   * written. The user's git hooks are suppressed for it through an empty `core.hooksPath` (never
   * `--no-verify`), so the commit is the same on every machine (ON-35, P3). The branch ref then moves with `update-ref <ref> <new> <tip>`, which fails when the
   * branch moved meanwhile instead of overwriting it.
   */
  async commitTree(
    repositoryPath: string,
    branch: string,
    treeDirectory: string,
    message: IGitCommitMessage,
  ): Promise<string | null> {
    return this.scratchWorktrees.run(repositoryPath, branch, async (scratch) => {
      if (!(await this.stageTree(scratch.directory, treeDirectory))) {
        return null;
      }
      const commit = await this.commitStaged(scratch.directory, message, scratch.hooksOff);
      await this.scratchWorktrees.moveBranch(repositoryPath, scratch, commit);
      return commit;
    });
  }

  /**
   * Cherry-picks a commit onto a local branch without touching the user's checkout, adding a
   * trailer to the picked commit's message, and lets a resolver settle the files it leaves unmerged.
   *
   * @param repositoryPath - the repository's working directory.
   * @param branch - the local branch that receives the commit, by name (no `refs/heads/`).
   * @param pick - the commit, its trailer, and the resolver or `null`.
   * @returns the new commit and no conflicting paths, with the paths the resolver settled and its
   *   notes, which nothing has recorded; or, when
   *   git's 3-way merge leaves files unmerged and the resolver does not settle every one, a `null`
   *   commit and those paths, with the branch not moved. A pick its vetter refuses is committed
   *   in the scratch worktree only: a `null` commit, `isVetRefused`, and the files its check flagged,
   *   the branch not moved.
   * @throws RevisionNotFoundException when the repository has no such local branch.
   * @throws GitCommandFailedException when the branch is checked out in any working tree, the pick
   *   fails for a reason other than a conflict (a merge commit, an unknown commit), or git cannot run.
   * @remarks
   * Made in a scratch worktree with the user's hooks suppressed, as `commitTree` is. Rerere is off,
   * as on every command, so no recorded resolution replays and the user's `.git/rr-cache` is never
   * read or written (ON-59; replay is phase 3). The commit reuses the picked commit's message and
   * author (`-C`), so the generated commit's trailers carry over. A pick that changes nothing still
   * commits, empty, so the trailer records that the generated commit was integrated (a stainlex
   * choice). A settled file is staged with the mode all three versions share.
   */
  async cherryPick(
    repositoryPath: string,
    branch: string,
    pick: ICherryPickRequest,
  ): Promise<ICherryPickOutcome> {
    return this.scratchWorktrees.run(repositoryPath, branch, async (scratch) => {
      const pickArguments = ['cherry-pick', '--no-commit', pick.commit];
      const outcome = await this.commands.runGit(
        scratch.directory,
        pickArguments,
        scratch.hooksOff,
      );
      const conflictingPaths = await this.conflicts.listUnmergedPaths(scratch.directory);
      const resolution =
        conflictingPaths.length === 0
          ? null
          : await this.conflicts.settle(scratch.directory, conflictingPaths, pick.resolver);
      if (conflictingPaths.length > 0 && resolution === null) {
        return {
          commit: null,
          conflictingPaths,
          resolvedPaths: [],
          notes: [],
          isVetRefused: false,
        };
      }
      if (resolution === null) {
        this.commands.assertSucceeded(scratch.directory, pickArguments, outcome);
      }
      const picked = await this.commitPick(scratch, pick);
      const refusedPaths = await this.vetPick(scratch.directory, pick, picked);
      if (refusedPaths !== null) {
        return {
          commit: null,
          conflictingPaths: refusedPaths,
          resolvedPaths: [],
          notes: [],
          isVetRefused: true,
        };
      }
      await this.scratchWorktrees.moveBranch(repositoryPath, scratch, picked);
      return {
        commit: picked,
        conflictingPaths: [],
        resolvedPaths: conflictingPaths,
        notes: resolution?.notes ?? [],
        isVetRefused: false,
      };
    });
  }

  /**
   * Commits the inverse of one commit's change on top of a local branch, as `git revert` does,
   * without touching the user's checkout.
   *
   * @param repositoryPath - the repository's working directory.
   * @param branch - the local branch that receives the revert, by name (no `refs/heads/`).
   * @param commit - the one-parent commit whose change is undone, as a full hash. It need not be on
   *   the branch: the inverse is a 3-way merge with the commit as base, so a squash-merged change
   *   is undone as well.
   * @param message - the revert's message and its trailers.
   * @returns `reverted` with the new commit; or, with no commit and the branch not moved,
   *   `conflicted` when the inverse conflicts with what the branch holds now (a conflict is never
   *   settled here), or `nothingToRevert` when the branch already lacks the change.
   * @throws RevisionNotFoundException when the repository has no such local branch.
   * @throws GitCommandFailedException when the branch is checked out in any working tree, the
   *   revert fails for a reason other than a conflict, or git cannot run.
   * @remarks Made in a scratch worktree with the user's hooks suppressed, as `commitTree` is. Later
   *   commits on the branch are kept: only the one commit's change is undone (P5).
   */
  async revertCommit(
    repositoryPath: string,
    branch: string,
    commit: string,
    message: IGitCommitMessage,
  ): Promise<IRevertOutcome> {
    return this.scratchWorktrees.run(repositoryPath, branch, async (scratch) => {
      const revertArguments = ['revert', '--no-commit', commit];
      const outcome = await this.commands.runGit(
        scratch.directory,
        revertArguments,
        scratch.hooksOff,
      );
      if ((await this.conflicts.listUnmergedPaths(scratch.directory)).length > 0) {
        return { status: RevertStatus.conflicted, commit: null };
      }
      this.commands.assertSucceeded(scratch.directory, revertArguments, outcome);
      if (!(await this.hasStagedChanges(scratch.directory))) {
        return { status: RevertStatus.nothingToRevert, commit: null };
      }
      const reverted = await this.commitStaged(scratch.directory, message, scratch.hooksOff);
      await this.scratchWorktrees.moveBranch(repositoryPath, scratch, reverted);
      return { status: RevertStatus.reverted, commit: reverted };
    });
  }

  /**
   * Tells whether a scratch worktree's index differs from its `HEAD`.
   *
   * @param worktreeDirectory - the scratch worktree.
   * @returns whether anything is staged.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async hasStagedChanges(worktreeDirectory: string): Promise<boolean> {
    const diffArguments = ['diff', '--cached', '--quiet'];
    const outcome = await this.commands.runGit(worktreeDirectory, diffArguments, {});
    if (outcome.spawnError === null && !outcome.timedOut && outcome.exitCode === 1) {
      return true;
    }
    this.commands.assertSucceeded(worktreeDirectory, diffArguments, outcome);
    return false;
  }

  /**
   * Commits a merged pick in its scratch worktree, reusing the picked commit's message and author
   * and appending the pick's trailer; empty when it changes nothing.
   *
   * @param scratch - the scratch worktree, with the user's hooks suppressed.
   * @param pick - the picked commit and its trailer.
   * @returns the new commit, not yet on any branch.
   */
  private async commitPick(scratch: IScratchWorktree, pick: ICherryPickRequest): Promise<string> {
    const trailerArgument = `${pick.trailer.key}: ${pick.trailer.value}`;
    const commitArguments = ['commit', '--quiet', '--allow-empty', '-C', pick.commit];
    await this.commands.runSucceeding(
      scratch.directory,
      [...commitArguments, '--trailer', trailerArgument],
      scratch.hooksOff,
    );
    return this.resolveRevision(scratch.directory, 'HEAD');
  }

  /**
   * Lets the pick's vetter refuse a committed pick before the branch moves to it (F37 post-merge
   * vetting). A refused pick's resolver notes are dropped with it: it never landed.
   *
   * @param worktreeDirectory - the scratch worktree the pick was committed in.
   * @param pick - the pick, with its vetter.
   * @param picked - the committed pick, not yet on the branch.
   * @returns `null` when the pick may land (no vetter, or it passed); otherwise the files the check
   *   flagged, sorted, for the conflict review, or every path the pick changed when it flagged none,
   *   so a review always names a file.
   */
  private async vetPick(
    worktreeDirectory: string,
    pick: ICherryPickRequest,
    picked: string,
  ): Promise<readonly string[] | null> {
    const flaggedPaths = pick.vetter === null ? null : await pick.vetter.vet(picked);
    if (flaggedPaths === null || flaggedPaths.length > 0) {
      return flaggedPaths;
    }
    return this.conflicts.listChangedPaths(worktreeDirectory);
  }

  /**
   * Pushes local branches to a remote, fast-forward only. Never forces.
   *
   * @param repositoryPath - the repository's working directory.
   * @param remote - the remote's name.
   * @param branches - local branch names (no `refs/heads/`). The refspec is built here as
   *   `refs/heads/<b>:refs/heads/<b>`, and nothing else is passed but `--atomic` when asked: no `--force`,
   *   `--force-with-lease` or `+` refspec ever (F37).
   * @param options - the step to redo after a rejection, and whether the push is atomic.
   * @returns once every branch is pushed; at once when `branches` is empty.
   * @throws PushRejectedException when the remote rejects all `pushAttemptLimit` attempts.
   * @throws GitCommandFailedException when git cannot run or the push fails for another reason.
   */
  async pushFastForward(
    repositoryPath: string,
    remote: string,
    branches: readonly string[],
    options: IPushOptions = {},
  ): Promise<void> {
    if (branches.length === 0) {
      return;
    }
    const gitArguments = [
      'push',
      ...(options.isAtomic === true ? ['--atomic'] : []),
      remote,
      ...branches.map((branch) => `refs/heads/${branch}:refs/heads/${branch}`),
    ];
    for (let attempt = 1; attempt <= pushAttemptLimit; attempt += 1) {
      const outcome = await this.commands.runGit(repositoryPath, gitArguments, {});
      if (!this.isPushRejected(outcome)) {
        this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
        return;
      }
      if (attempt < pushAttemptLimit) {
        await this.fetch(repositoryPath, remote);
        await options.redoStep?.();
      }
    }
    throw new PushRejectedException(repositoryPath, remote, branches, pushAttemptLimit);
  }

  /**
   * Fingerprints every hunk of the diff between two commits (see {@link GitPatchService}).
   *
   * @param repositoryPath - the repository's working directory.
   * @param from - the older commit.
   * @param to - the newer commit.
   * @param excludedPaths - repo-relative paths left out of the diff.
   * @returns one fingerprint per hunk.
   * @throws GitCommandFailedException when git cannot run.
   */
  fingerprintHunks(
    repositoryPath: string,
    from: string,
    to: string,
    excludedPaths: readonly string[],
  ): Promise<readonly IHunkFingerprint[]> {
    return this.patches.fingerprintHunks(repositoryPath, from, to, excludedPaths);
  }

  /**
   * Sets local branches back to earlier commits in one transaction, each compare-and-swapped from
   * its expected tip (see {@link ScratchWorktreeService.resetBranches}). It is the one local rewind
   * (the custom-code invariant's reset); nothing is pushed.
   *
   * @param repositoryPath - the repository's working directory.
   * @param resets - each branch, the tip it must be at, and the commit it is set to.
   * @returns once every branch points at its target.
   * @throws GitCommandFailedException when a branch is checked out or has moved: none is reset.
   */
  resetBranches(repositoryPath: string, resets: readonly IBranchReset[]): Promise<void> {
    return this.scratchWorktrees.resetBranches(repositoryPath, resets);
  }

  /**
   * Makes a scratch worktree hold exactly the files of a directory.
   *
   * @param worktreeDirectory - the scratch worktree.
   * @param treeDirectory - the directory whose files replace the worktree's.
   * @returns once the files are copied; a `.git` entry in either is left alone.
   */
  private async replaceWorktreeFiles(
    worktreeDirectory: string,
    treeDirectory: string,
  ): Promise<void> {
    for (const entry of await readdir(worktreeDirectory)) {
      if (entry !== '.git') {
        await rm(join(worktreeDirectory, entry), { recursive: true, force: true });
      }
    }
    await cp(treeDirectory, worktreeDirectory, {
      recursive: true,
      filter: (source) => basename(source) !== '.git',
    });
  }

  /**
   * Makes a scratch worktree hold exactly the files of a directory, staged.
   *
   * @param worktreeDirectory - the scratch worktree.
   * @param treeDirectory - the directory whose files replace the worktree's.
   * @returns whether anything differs from the worktree's checked-out commit.
   */
  private async stageTree(worktreeDirectory: string, treeDirectory: string): Promise<boolean> {
    await this.replaceWorktreeFiles(worktreeDirectory, treeDirectory);
    await this.commands.runSucceeding(worktreeDirectory, ['add', '--all'], {});
    const stagedFiles = await this.commands.readSucceeding(worktreeDirectory, [
      'diff',
      '--cached',
      '--name-only',
    ]);
    return stagedFiles !== '';
  }

  /**
   * Commits what is staged in a scratch worktree.
   *
   * @param worktreeDirectory - the scratch worktree.
   * @param message - the message, whose trailers follow its text after a blank line.
   * @param environment - variables the commit needs, such as the empty hooks path.
   * @returns the new commit.
   */
  private async commitStaged(
    worktreeDirectory: string,
    message: IGitCommitMessage,
    environment: Readonly<Record<string, string>>,
  ): Promise<string> {
    await this.commands.runSucceeding(
      worktreeDirectory,
      ['commit', '--quiet', '-m', this.commands.formatCommitMessage(message)],
      environment,
    );
    return this.resolveRevision(worktreeDirectory, 'HEAD');
  }

  /**
   * Tells a push the remote refused from one that failed for another reason.
   *
   * @param outcome - how `git push` ended.
   * @returns whether it ran, failed, and named a rejected ref.
   */
  private isPushRejected(outcome: IChildProcessOutcome): boolean {
    return (
      outcome.spawnError === null &&
      !outcome.timedOut &&
      outcome.exitCode !== 0 &&
      pushRejectionPattern.test(outcome.stderr)
    );
  }
}
