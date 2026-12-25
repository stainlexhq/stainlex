import { resolve } from 'node:path';

import type { IGitGrepMatch } from '../interfaces/i-git-grep-match.js';
import type { IGitPathState } from '../interfaces/i-git-path-state.js';
import type { GitCommandService } from './git-command.service.js';

/** Printed by git, in the pinned locale, when a directory is not inside a working tree. */
const outsideWorkTreePattern = /not a git repository|must be run in a work tree/;

/** `git rev-parse` exits `128` outside a repository. */
const outsideRepositoryExitCode = 128;

/**
 * Set on every command here: pathspecs are literal, so a file named `*.yml` names that one file;
 * and `GIT_OPTIONAL_LOCKS=0`, so a status read never refreshes the user's index.
 */
const literalNoLocksEnvironment: Readonly<Record<string, string>> = {
  GIT_LITERAL_PATHSPECS: '1',
  GIT_OPTIONAL_LOCKS: '0',
};

/** `git grep` exits `1` when no line matched, which is an answer, not a failure. */
const noMatchExitCode = 1;

/** The two status letters of an untracked entry in `git status --porcelain`. */
const untrackedStatus = '??';

/**
 * Reads and changes the files of a user's working tree for `stainlex init`'s import (M19 design
 * §3.3): finds the working tree, tells whether git can restore given files, and moves and removes
 * them with `git mv` and `git rm`.
 *
 * @remarks
 * - Every command runs through {@link GitCommandService}, so line endings are pinned
 *   (`core.autocrlf=false`): a file is unmodified only when its bytes equal the index's, which is
 *   what makes `git restore` an exact undo.
 * - It never commits, stages anything but the moves and removals it is asked for, or touches a path
 *   it was not given.
 */
export class GitWorkingTreeService {
  /**
   * @param commands - runs each git command, isolated and with the fixed options.
   */
  constructor(private readonly commands: GitCommandService) {}

  /**
   * Finds the root of the working tree a directory is in.
   *
   * @param directory - any directory.
   * @returns the working tree's root, absolute, or `null` when the directory is in no working tree
   *   (a plain directory, or inside a bare repository).
   * @throws GitCommandFailedException when git cannot run, or fails for another reason.
   */
  async findWorkTreeRoot(directory: string): Promise<string | null> {
    const gitArguments = ['rev-parse', '--show-toplevel'];
    const outcome = await this.commands.runGit(directory, gitArguments, {});
    const isOutside =
      outcome.spawnError === null &&
      outcome.exitCode === outsideRepositoryExitCode &&
      outsideWorkTreePattern.test(outcome.stderr);
    if (isOutside) {
      return null;
    }
    this.commands.assertSucceeded(directory, gitArguments, outcome);
    return resolve(outcome.stdout.trim());
  }

  /**
   * Reads whether each file is tracked, staged or modified.
   *
   * @param rootDirectory - the working tree's root.
   * @param paths - the files, as POSIX paths from the root.
   * @returns one state per path, in the order given.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readPathStates(
    rootDirectory: string,
    paths: readonly string[],
  ): Promise<readonly IGitPathState[]> {
    if (paths.length === 0) {
      return [];
    }
    const tracked = new Set(
      await this.listNulSeparated(rootDirectory, ['ls-files', '-z', '--', ...paths]),
    );
    const statuses = this.toStatusByPath(
      await this.listNulSeparated(rootDirectory, [
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--',
        ...paths,
      ]),
    );
    return paths.map((path) => {
      const status = statuses.get(path) ?? '  ';
      const isUntracked = status === untrackedStatus;
      return {
        path,
        isTracked: tracked.has(path),
        isStaged: !isUntracked && !status.startsWith(' '),
        isModified: !isUntracked && status[1] !== ' ',
      };
    });
  }

  /**
   * Reads the index entries of tracked files, as `git update-index -z --index-info` takes them back,
   * so a staged version that a move or removal drops can be restored.
   *
   * @param rootDirectory - the working tree's root.
   * @param paths - the tracked files, as POSIX paths from the root.
   * @returns the `git ls-files -s -z` output: one `<mode> <blob> <stage>	<path>` entry per file,
   *   each ended by a NUL; empty when no path is given.
   * @throws GitCommandFailedException when git cannot run.
   */
  async readIndexEntries(rootDirectory: string, paths: readonly string[]): Promise<string> {
    if (paths.length === 0) {
      return '';
    }
    const gitArguments = ['ls-files', '-s', '-z', '--', ...paths];
    const outcome = await this.commands.runGitList(
      rootDirectory,
      gitArguments,
      literalNoLocksEnvironment,
    );
    this.commands.assertSucceeded(rootDirectory, gitArguments, outcome);
    return outcome.stdout;
  }

  /**
   * Moves a tracked file with `git mv`, so `git log --follow` reaches its history once committed.
   *
   * @param rootDirectory - the working tree's root.
   * @param fromPath - the tracked file, as a POSIX path from the root.
   * @param toPath - where it goes, as a POSIX path from the root. Its directory must exist; a file
   *   already there is replaced (`-f`).
   * @throws GitCommandFailedException when git refuses.
   */
  move(rootDirectory: string, fromPath: string, toPath: string): Promise<void> {
    return this.commands.runSucceeding(
      rootDirectory,
      ['mv', '-f', '--', fromPath, toPath],
      literalNoLocksEnvironment,
    );
  }

  /**
   * Deletes a tracked file with `git rm`, from the index and the working tree.
   *
   * @param rootDirectory - the working tree's root.
   * @param path - the tracked file, as a POSIX path from the root.
   * @throws GitCommandFailedException when git refuses.
   * @remarks `-f`: the caller's guard has already proved git can restore the file, or backed it up
   *   under `--allow-dirty`, so git's own up-to-date check would only refuse that case.
   */
  remove(rootDirectory: string, path: string): Promise<void> {
    return this.commands.runSucceeding(
      rootDirectory,
      ['rm', '-f', '--quiet', '--', path],
      literalNoLocksEnvironment,
    );
  }

  /**
   * Finds every line of a tracked file that holds any of the texts (`git grep -n`), so an import can
   * list the files that still name what it renamed (M19 design appendix §5.2).
   *
   * @param rootDirectory - the working tree's root.
   * @param texts - the texts, matched literally and case-sensitively; at least one.
   * @returns the lines, ordered by file then line, as git lists them; empty when none matched.
   * @throws GitCommandFailedException when git cannot run, or fails for another reason.
   * @remarks Binary files are skipped (`-I`); untracked and ignored files are never searched.
   */
  async grepTrackedFiles(
    rootDirectory: string,
    texts: readonly string[],
  ): Promise<readonly IGitGrepMatch[]> {
    const gitArguments = [
      'grep',
      '-n',
      '-I',
      '-z',
      '--full-name',
      '--fixed-strings',
      ...texts.flatMap((text) => ['-e', text]),
    ];
    const outcome = await this.commands.runGitList(
      rootDirectory,
      gitArguments,
      literalNoLocksEnvironment,
    );
    if (outcome.spawnError === null && outcome.exitCode === noMatchExitCode) {
      return [];
    }
    this.commands.assertSucceeded(rootDirectory, gitArguments, outcome);
    return outcome.stdout
      .split('\n')
      .filter((record) => record !== '')
      .map((record) => {
        const [path = '', line = '0', ...text] = record.split('\0');
        return { path, line: Number(line), text: text.join('\0') };
      });
  }

  /**
   * Lists every file git tracks in the repository a directory is in (`git ls-files`), so an import
   * can expand an ignore file's globs against them (M19 task 1513).
   *
   * @param directory - any directory inside the repository.
   * @returns the tracked files, as POSIX paths from the working tree's root, in git's byte order
   *   (code-point order for UTF-8 paths); empty when the directory is in no working tree.
   * @throws GitCommandFailedException when git cannot run, or fails for another reason.
   */
  async listTrackedFiles(directory: string): Promise<readonly string[]> {
    const rootDirectory = await this.findWorkTreeRoot(directory);
    return rootDirectory === null
      ? []
      : this.listNulSeparated(rootDirectory, ['ls-files', '-z', '--full-name']);
  }

  /**
   * Runs a command whose output is a NUL-separated list.
   *
   * @param rootDirectory - the working tree's root.
   * @param gitArguments - the subcommand and its arguments.
   * @returns the fields, without the empty one after the last NUL.
   * @throws GitCommandFailedException when it fails.
   */
  private async listNulSeparated(
    rootDirectory: string,
    gitArguments: readonly string[],
  ): Promise<readonly string[]> {
    const outcome = await this.commands.runGitList(
      rootDirectory,
      gitArguments,
      literalNoLocksEnvironment,
    );
    this.commands.assertSucceeded(rootDirectory, gitArguments, outcome);
    return outcome.stdout.split('\0').filter((field) => field !== '');
  }

  /**
   * Reads `git status --porcelain=v1 -z` fields into each path's two status letters.
   *
   * @param fields - the NUL-separated fields.
   * @returns the letters by path. A rename's or copy's second field (its old path) is skipped.
   */
  private toStatusByPath(fields: readonly string[]): ReadonlyMap<string, string> {
    const statuses = new Map<string, string>();
    for (let index = 0; index < fields.length; index += 1) {
      const field = fields[index] ?? '';
      const status = field.slice(0, 2);
      statuses.set(field.slice(3), status);
      if (status.startsWith('R') || status.startsWith('C')) {
        index += 1;
      }
    }
    return statuses;
  }
}
