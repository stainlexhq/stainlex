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

/** The config keys that decide a checkout's line endings, as `git config --get-regexp` takes them. */
const lineEndingKeys = '^core\\.(autocrlf|eol)$';

/** The options that check a text file out with LF, and with CRLF. */
const restoreAsLf: readonly string[] = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf'];
const restoreAsCrlf: readonly string[] = ['-c', 'core.autocrlf=true'];

/** `git grep` and `git config` exit `1` when nothing matched, which is an answer, not a failure. */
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
 *   (`core.autocrlf=false`), except where the answer must be the one the user's git gives: the status
 *   read, and which options make `git restore` an exact undo.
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
   * Reads whether each file is tracked, staged or modified, as the user's own `git status` would say:
   * their `core.autocrlf` and `core.eol` apply, so a CRLF checkout of an LF file is clean.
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
        ...(await this.readLineEndingOptions(rootDirectory)),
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
   * Finds the git options that make `git restore` write a clean file's bytes exactly as they are on
   * disk.
   *
   * @param rootDirectory - the working tree's root.
   * @param path - the tracked, unmodified file, as a POSIX path from the root.
   * @param text - its text on disk.
   * @returns the options, as `-c <key>=<value>` arguments: none when the user's own settings already give
   *   the text back; or `null` when no setting does (its line endings are mixed).
   * @throws GitCommandFailedException when git cannot run.
   * @remarks A clean file differs from `HEAD` in line endings only, so the settings tried are the
   *   user's, then LF, then CRLF.
   */
  async findRestoreOptions(
    rootDirectory: string,
    path: string,
    text: string,
  ): Promise<readonly string[] | null> {
    const userOptions = await this.readLineEndingOptions(rootDirectory);
    if ((await this.readCheckoutText(rootDirectory, path, userOptions)) === text) {
      return [];
    }
    for (const options of [restoreAsLf, restoreAsCrlf]) {
      if ((await this.readCheckoutText(rootDirectory, path, options)) === text) {
        return options;
      }
    }
    return null;
  }

  /**
   * Reads what a checkout under some options would write for a file at `HEAD`.
   *
   * @param rootDirectory - the working tree's root.
   * @param path - the file, as a POSIX path from the root.
   * @param options - the `-c` arguments.
   * @returns the text.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async readCheckoutText(
    rootDirectory: string,
    path: string,
    options: readonly string[],
  ): Promise<string> {
    const gitArguments = [...options, 'cat-file', '--filters', `HEAD:${path}`];
    const outcome = await this.commands.readFile(
      rootDirectory,
      gitArguments,
      literalNoLocksEnvironment,
    );
    this.commands.assertSucceeded(rootDirectory, gitArguments, outcome);
    return outcome.stdout;
  }

  /**
   * Reads the user's effective `core.autocrlf` and `core.eol`, from their system, global and
   * repository config, as options for a command that is otherwise isolated from them.
   *
   * @param rootDirectory - the working tree's root.
   * @returns the `-c` arguments, the setting that wins last; none when neither is set.
   * @throws GitCommandFailedException when git cannot run.
   */
  private async readLineEndingOptions(rootDirectory: string): Promise<readonly string[]> {
    const gitArguments = ['config', '--null', '--get-regexp', lineEndingKeys];
    const outcome = await this.commands.runGitAsUser(rootDirectory, gitArguments);
    if (outcome.spawnError === null && outcome.exitCode === noMatchExitCode) {
      return [];
    }
    this.commands.assertSucceeded(rootDirectory, gitArguments, outcome);
    return outcome.stdout
      .split('\0')
      .filter((entry) => entry !== '')
      .flatMap((entry) => ['-c', entry.replace(/^([^\n]*)\n/u, '$1=')]);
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
