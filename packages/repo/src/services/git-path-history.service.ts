import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { gitFileLimitChars } from '../constants/git-command-limits.constant.js';
import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import { GitFileTooLongException } from '../exceptions/git-file-too-long.exception.js';
import { RevisionNotFoundException } from '../exceptions/revision-not-found.exception.js';
import type { ICommitWindow } from '../interfaces/i-commit-window.js';
import type { IDatedCommit } from '../interfaces/i-dated-commit.js';
import type { IGitRenameSource } from '../interfaces/i-git-rename-source.js';
import type { ITreeBlob } from '../interfaces/i-tree-blob.js';
import type { GitCommandService } from './git-command.service.js';

/** The tree modes of a regular file, plain or executable; a symlink (`120000`) or gitlink is neither. */
const regularFileModes: readonly string[] = ['100644', '100755'];

/**
 * An `ls-tree -z` listing of exactly one blob: its mode, its object id and its path, then the NUL
 * that ends the one entry. A listing of a tree, or of more than one entry, does not match.
 */
const singleBlobListingPattern = /^(\d{6}) blob ([0-9a-f]+)\t([^\0]*)\0$/;

/** The one path a byte read checks a blob out to, inside its own temporary directory. */
const exportedFileName = 'blob';

/** One `git log` line: the hash, the committer seconds and the parents, separated by tabs. */
const datedCommitFormat = '--format=%H%x09%ct%x09%P';

/**
 * Reads when commits were made and which commits changed given paths, and names the blobs a tree
 * holds by their git object id, so a file can be compared with a revision's copy without reading
 * the copy's bytes (F46 `adopt`, the input-pinning ladder's rung 4).
 *
 * @remarks
 * - Read-only: every command reads git's object and ref stores, so a bare mirror works and nothing
 *   is written, fetched or cloned.
 * - Every command pins discovery to the repository (a plain directory inside another repository is
 *   refused, not read as that repository) and sets `GIT_OPTIONAL_LOCKS=0`.
 * - A list longer than the kept output raises instead of returning a cut list.
 */
export class GitPathHistoryService {
  /**
   * @param commands - runs each git command, isolated and with the fixed options.
   */
  constructor(private readonly commands: GitCommandService) {}

  /**
   * Reads a commit's committer time and first parent.
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @param revision - the commit, branch or other revision to read.
   * @returns the commit, dated.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readDatedCommit(repositoryPath: string, revision: string): Promise<IDatedCommit> {
    const commit = await this.resolveCommit(repositoryPath, revision);
    const gitArguments = ['log', '-1', datedCommitFormat, commit];
    const [dated] = await this.readDatedLog(repositoryPath, gitArguments);
    if (dated === undefined) {
      throw new GitCommandFailedException(repositoryPath, gitArguments, 'it printed nothing');
    }
    return dated;
  }

  /**
   * Lists the commits reachable from a revision that change any of the paths, within a window of
   * committer time.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the newest end of the history.
   * @param paths - POSIX paths from the repository root.
   * @param window - the committer-time span to keep.
   * @returns the commits, newest first, in git's order.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run, or the list is longer than the kept
   *   output.
   * @remarks
   * Git's `--since` and `--until` only narrow the walk; the window is checked again here on each
   * commit's committer seconds, so the result never holds a commit outside it.
   */
  async listCommitsChanging(
    repositoryPath: string,
    revision: string,
    paths: readonly string[],
    window: ICommitWindow,
  ): Promise<readonly IDatedCommit[]> {
    const tip = await this.resolveCommit(repositoryPath, revision);
    const { afterSeconds, untilSeconds } = window;
    const since = afterSeconds === null ? [] : [`--since=@${String(afterSeconds + 1)}`];
    const commits = await this.readDatedLog(repositoryPath, [
      'log',
      datedCommitFormat,
      ...since,
      `--until=@${String(untilSeconds)}`,
      tip,
      '--',
      ...paths,
    ]);
    return commits.filter(
      ({ committedAtSeconds }) =>
        committedAtSeconds <= untilSeconds &&
        (afterSeconds === null || committedAtSeconds > afterSeconds),
    );
  }

  /**
   * Tells whether any commit after a base, on any parent, changed one of the paths, even when a
   * later commit changed it back (F37 acceptance 4).
   *
   * @param repositoryPath - the repository's working directory.
   * @param base - the commit whose history is left out.
   * @param tip - the newest end of the history.
   * @param paths - POSIX paths from the repository root, each taken literally.
   * @returns whether there is such a commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async isChangedSince(
    repositoryPath: string,
    base: string,
    tip: string,
    paths: readonly string[],
  ): Promise<boolean> {
    const changing = await this.commands.readSucceeding(repositoryPath, [
      'rev-list',
      '--full-history',
      '--max-count=1',
      tip,
      `^${base}`,
      '--',
      ...paths.map((path) => `:(literal)${path}`),
    ]);
    return changing !== '';
  }

  /**
   * Lists every line any first-parent commit after a base removed, in any file, a line it only
   * moved or changed included (F37 acceptance 4).
   *
   * @param repositoryPath - the repository's working directory.
   * @param base - the commit whose history is left out.
   * @param tip - the newest end of the history.
   * @returns the lines, trimmed; `null` when the changes are longer than the kept output, so a
   *   caller never reads a cut list as a whole one.
   * @throws GitCommandFailedException when git cannot run.
   */
  async listRemovedLines(
    repositoryPath: string,
    base: string,
    tip: string,
  ): Promise<ReadonlySet<string> | null> {
    const gitArguments = [
      'log',
      '--first-parent',
      '-m',
      '--format=',
      '--patch',
      '--unified=0',
      '--text',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      tip,
      `^${base}`,
    ];
    const outcome = await this.commands.runGitList(repositoryPath, gitArguments, {});
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.isOutputCut
      ? null
      : new Set(
          outcome.stdout
            .split('\n')
            .filter((line) => line.startsWith('-'))
            .map((line) => line.slice(1).trim()),
        );
  }

  /**
   * Finds where a file was renamed from (M19 design §4.6, `adopt` rung 2 after `init`): a staged
   * rename against `HEAD` first (a `git mv` not yet committed), else the newest commit that renamed
   * it (`git log --follow --diff-filter=R`), whose parent holds the old bytes.
   *
   * @param repositoryPath - the working tree's root.
   * @param filePath - the file's POSIX path from the root, under its new name.
   * @returns the revision and the old path, or `null` when no rename of the file is found (or the
   *   repository has no commit yet).
   * @throws GitCommandFailedException when git cannot run, or the renaming commit cannot be read.
   */
  async findRenameSource(
    repositoryPath: string,
    filePath: string,
  ): Promise<IGitRenameSource | null> {
    const environment = this.pinRead(repositoryPath);
    const staged = await this.commands.runGitList(
      repositoryPath,
      ['diff', '--cached', '-M', '--name-status', '-z', 'HEAD'],
      environment,
    );
    const stagedFrom = staged.exitCode === 0 ? this.findRenamedFrom(staged.stdout, filePath) : null;
    if (stagedFrom !== null) {
      return { revision: 'HEAD', path: stagedFrom };
    }
    const logArguments = ['log', '--follow', '--diff-filter=R', '-M', '-n', '1', '--format=%H'];
    const log = await this.commands.runGit(
      repositoryPath,
      [...logArguments, '--', filePath],
      environment,
    );
    const commit = log.exitCode === 0 ? log.stdout.trim() : '';
    if (commit === '') {
      return null;
    }
    const diffArguments = ['diff', '-M', '--name-status', '-z', `${commit}^`, commit];
    const renames = await this.commands.runGitList(repositoryPath, diffArguments, environment);
    this.commands.assertSucceeded(repositoryPath, diffArguments, renames);
    const from = this.findRenamedFrom(renames.stdout, filePath);
    return from === null ? null : { revision: `${commit}^`, path: from };
  }

  /**
   * Reads the old path of one rename out of a `--name-status -z` listing.
   *
   * @param listing - NUL-separated fields: a status, then one path, or two for a rename or copy.
   * @param toPath - the rename's new path.
   * @returns the old path, or `null` when no rename lands on `toPath`.
   */
  private findRenamedFrom(listing: string, toPath: string): string | null {
    const fields = listing.split('\0');
    for (let index = 0; index < fields.length;) {
      const status = fields[index] ?? '';
      if (status.startsWith('R') && fields[index + 2] === toPath) {
        return fields[index + 1] ?? null;
      }
      index += status.startsWith('R') || status.startsWith('C') ? 3 : 2;
    }
    return null;
  }

  /**
   * Reads the object id of the blob at a path in a revision's tree.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, tag or branch whose tree is read.
   * @param filePath - the file's POSIX path from the repository root.
   * @returns the blob's id, or `null` when the tree has no blob there.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readBlobId(
    repositoryPath: string,
    revision: string,
    filePath: string,
  ): Promise<string | null> {
    const commit = await this.resolveCommit(repositoryPath, revision);
    const gitArguments = ['ls-tree', commit, '--', filePath];
    const outcome = await this.commands.runGit(
      repositoryPath,
      gitArguments,
      this.pinRead(repositoryPath),
    );
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    const [, type, objectId] = outcome.stdout.trim().split(/\s+/);
    return type === 'blob' && objectId !== undefined ? objectId : null;
  }

  /**
   * Reads a regular file's exact bytes from a revision's tree, never from the working tree.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the commit, tag or branch whose tree is read.
   * @param filePath - the file's POSIX path from the repository root.
   * @returns the bytes, or `null` when the tree holds no regular file at exactly that path: no
   *   entry, a directory (with or without a trailing `/`, which `ls-tree` reads as the directory's
   *   children), a symlink or a gitlink. A path through a symlinked directory has no entry, so nothing outside
   *   the tree is ever read.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run, or the bytes written differ from the
   *   blob (a checkout filter rewrote them).
   * @remarks
   * Process output is text, so the blob is checked out of a throw-away index into a temporary
   * directory and read back as bytes; the checkout, its index and `HEAD` are never touched. The
   * bytes are checked against the blob's id, so a filter (an in-tree `.gitattributes`) can never
   * change them unnoticed.
   */
  async readFileBytesAt(
    repositoryPath: string,
    revision: string,
    filePath: string,
  ): Promise<Buffer | null> {
    const commit = await this.resolveCommit(repositoryPath, revision);
    const listArguments = ['ls-tree', '-z', commit, '--', filePath];
    const environment = this.pinRead(repositoryPath);
    const listing = await this.commands.runGit(repositoryPath, listArguments, environment);
    this.commands.assertSucceeded(repositoryPath, listArguments, listing);
    const blob = this.findRegularFile(listing.stdout, filePath);
    if (blob === null) {
      return null;
    }
    const { mode, objectId } = blob;
    const bytes = await this.exportBlob(repositoryPath, `${mode},${objectId}`, environment);
    if (this.computeBlobId(bytes) !== objectId) {
      throw new GitCommandFailedException(
        repositoryPath,
        listArguments,
        `the bytes checked out for ${filePath} differ from its blob ${objectId}`,
      );
    }
    return bytes;
  }

  /**
   * Picks the regular file at exactly one path out of an `ls-tree -z` listing.
   *
   * @param listing - what `ls-tree -z <commit> -- <path>` printed: NUL-ended `<mode> <type>
   *   <object>\t<path>` entries.
   * @param filePath - the path asked for.
   * @returns the file's mode and blob, or `null` unless the listing is that one path as a blob of a
   *   regular mode: a directory lists as a tree, or as its children when the path ends in `/`.
   */
  private findRegularFile(listing: string, filePath: string): ITreeBlob | null {
    const [, mode = '', objectId = '', entryPath] = singleBlobListingPattern.exec(listing) ?? [];
    const isRegularFile = entryPath === filePath && regularFileModes.includes(mode);
    return isRegularFile ? { mode, objectId } : null;
  }

  /**
   * Checks one blob out of a throw-away index into a temporary directory and reads its bytes.
   *
   * @param repositoryPath - the repository's working directory.
   * @param modeAndBlob - the entry's mode and blob id, as `<mode>,<blob>`.
   * @param environment - the read's pinned environment.
   * @returns the bytes git wrote.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async exportBlob(
    repositoryPath: string,
    modeAndBlob: string,
    environment: Readonly<Record<string, string>>,
  ): Promise<Buffer> {
    const exportDirectory = await mkdtemp(join(tmpdir(), 'stainlex-blob-export-'));
    try {
      const exportEnvironment = { ...environment, GIT_INDEX_FILE: join(exportDirectory, 'index') };
      const cacheInfo = `${modeAndBlob},${exportedFileName}`;
      await this.commands.runSucceeding(
        repositoryPath,
        ['update-index', '--add', '--cacheinfo', cacheInfo],
        exportEnvironment,
      );
      const prefix = `${join(exportDirectory, 'out')}/`;
      await this.commands.runSucceeding(
        repositoryPath,
        ['checkout-index', `--prefix=${prefix}`, '--', exportedFileName],
        exportEnvironment,
      );
      return await readFile(join(exportDirectory, 'out', exportedFileName));
    } finally {
      await rm(exportDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Lists every file in a revision's tree, whatever its depth, from git's object store
   * (`git ls-tree -r --name-only`, NUL-separated so no path is quoted).
   *
   * @param repositoryPath - the repository's working directory (a bare mirror's directory works).
   * @param revision - the commit, tag or branch whose tree is read.
   * @returns the repository-relative POSIX paths of the files, in git's order.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitFileTooLongException when the listing is longer than {@link gitFileLimitChars}
   *   characters: it is never returned cut.
   * @throws GitCommandFailedException when git cannot run.
   */
  async listFilesAt(repositoryPath: string, revision: string): Promise<readonly string[]> {
    const commit = await this.resolveCommit(repositoryPath, revision);
    const gitArguments = ['ls-tree', '-r', '-z', '--name-only', commit];
    const outcome = await this.commands.readFile(
      repositoryPath,
      gitArguments,
      this.pinRead(repositoryPath),
    );
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    if (outcome.isOutputCut) {
      throw new GitFileTooLongException(
        repositoryPath,
        `${revision} (file list)`,
        gitFileLimitChars,
      );
    }
    return outcome.stdout.split('\0').filter((path) => path !== '');
  }

  /**
   * Computes the object id git gives a blob of these bytes, as `git hash-object` would, without
   * running git or writing an object.
   *
   * @param rawBytes - the file exactly as read, line endings included.
   * @returns 40 lowercase hex characters (a SHA-1 repository's object id).
   * @remarks
   * A SHA-256 repository's ids never equal it, so a comparison there reads as a difference, never
   * as a false match.
   */
  computeBlobId(rawBytes: Uint8Array): string {
    return createHash('sha1')
      .update(`blob ${String(rawBytes.byteLength)}\0`)
      .update(rawBytes)
      .digest('hex');
  }

  /**
   * Resolves a revision to the commit it names.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - a branch, tag, commit or other revision.
   * @returns the full commit hash.
   * @throws RevisionNotFoundException when the repository has no such commit.
   * @throws GitCommandFailedException when git cannot run, or `repositoryPath` is not itself a
   *   repository.
   * @remarks
   * Not the shared `findCommit`: this lookup is pinned like every other read here, so a plain
   * directory inside another repository is refused before anything is read from that repository.
   * A missing revision is told from a failure by `GitCommandService.isRevisionMissing`.
   */
  private async resolveCommit(repositoryPath: string, revision: string): Promise<string> {
    const gitArguments = [
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `${revision}^{commit}`,
    ];
    const outcome = await this.commands.runGit(
      repositoryPath,
      gitArguments,
      this.pinRead(repositoryPath),
    );
    if (this.commands.isRevisionMissing(outcome)) {
      throw new RevisionNotFoundException(repositoryPath, revision);
    }
    this.commands.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Runs a `git log` that prints {@link datedCommitFormat} lines and reads them.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the `log` subcommand and its arguments.
   * @returns the commits, in git's order.
   * @throws GitCommandFailedException when git fails or its output was cut.
   */
  private async readDatedLog(
    repositoryPath: string,
    gitArguments: readonly string[],
  ): Promise<IDatedCommit[]> {
    const outcome = await this.commands.runGit(
      repositoryPath,
      gitArguments,
      this.pinRead(repositoryPath),
    );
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
        const [commit = '', seconds = '', parents = ''] = line.split('\t');
        const [parent = null] = parents.split(' ').filter((hash) => hash !== '');
        return { commit, parent, committedAtSeconds: Number(seconds) };
      });
  }

  /**
   * The environment of every read: discovery pinned to the repository, and no optional locks.
   *
   * @param repositoryPath - the directory the command runs in.
   * @returns the environment.
   */
  private pinRead(repositoryPath: string): Readonly<Record<string, string>> {
    return { ...this.commands.pinDiscovery(repositoryPath), GIT_OPTIONAL_LOCKS: '0' };
  }
}
