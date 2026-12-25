import { dirname, resolve } from 'node:path';

import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';

import {
  gitCommandTimeoutMs,
  gitFileLimitChars,
  gitListLimitChars,
  gitOutputLimitChars,
} from '../constants/git-command-limits.constant.js';
import { gitIdentityEnvironment } from '../constants/git-identity.constant.js';
import { GitCommandFailedException } from '../exceptions/git-command-failed.exception.js';
import type { IGitCommitMessage } from '../interfaces/i-git-commit-message.js';

/** Set before every subcommand, so a user's or system `core.autocrlf=true` never rewrites bytes. */
const lineEndingOverride: readonly string[] = ['-c', 'core.autocrlf=false'];

/**
 * Set on every command, in every repository: rerere off, so nothing git runs inside the command,
 * its automatic maintenance included, reads, prunes, writes or creates the user's `.git/rr-cache`
 * (git turns rerere on by itself once that directory exists); and `gc.auto=0`, so a stainlex fetch
 * or commit never starts `git gc --auto`. Maintenance tasks the user enabled still run (ON-55,
 * ON-59).
 */
const userStateOverrides: readonly string[] = ['-c', 'rerere.enabled=false', '-c', 'gc.auto=0'];

/**
 * Set in every command's environment, so git reads no system gitconfig: its output never depends on
 * the machine (a system `core.autocrlf`, `core.eol` or filter), only on the repository and the
 * options set here. With the isolated environment dropping `HOME`, no global config is read either.
 */
const noSystemConfigEnvironment: Readonly<Record<string, string>> = { GIT_CONFIG_NOSYSTEM: '1' };

/** Pins git's messages to English, so the stderr that is parsed or reported never depends on the machine (ON-35). */
const stableLocaleEnvironment: Readonly<Record<string, string>> = { LC_ALL: 'C', LANGUAGE: 'C' };

/** `git rev-parse --verify --quiet` exits `1`, printing nothing, when the revision does not exist. */
const revisionMissingExitCode = 1;

/**
 * Runs git commands for `GitRepositoryService`: the one place a git process is started, and the one
 * place its environment and fixed options are set.
 *
 * @remarks
 * - Every command runs through `IProcessRunner`, the one spawn path, never a spawn of its own.
 * - Every command runs in an isolated environment, so a `GIT_DIR`, `GIT_INDEX_FILE` or
 *   `GIT_WORK_TREE` that a git hook exported (the pre-push `pnpm check`) cannot point it at another
 *   repository. The environment also drops the home directory, so no global config is read.
 * - Every command runs with rerere and automatic gc off ({@link userStateOverrides}), so the user's
 *   `.git/rr-cache` is never touched (ON-59).
 * - Every command runs with `core.autocrlf=false` and {@link gitIdentityEnvironment}, so the bytes it
 *   writes and the identity it uses are the same on every machine (M6 plan, review focus 3), and
 *   with `GIT_CONFIG_NOSYSTEM=1`, so no system gitconfig is read.
 * - Every command passes `-c safe.directory=<the repository's absolute path>`. Git refuses a
 *   repository owned by another user ("dubious ownership", as in a CI container whose checkout
 *   belongs to the runner's user) unless `safe.directory` names it, and it honours that key only
 *   from protected config, which includes the command line. With no global config read, the command
 *   line is the one place it can come from, and naming the one repository trusts nothing else.
 */
export class GitCommandService {
  /**
   * @param runner - runs each git command.
   * @param gitExecutable - the git to run: `git` from `PATH`, or an absolute path.
   */
  constructor(
    private readonly runner: IProcessRunner,
    private readonly gitExecutable: string,
  ) {}

  /**
   * Looks a revision up as a commit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param revision - the revision to look up. `--end-of-options` keeps one that starts with `-`
   *   from being read as an option.
   * @returns the full commit hash, or `null` when the repository has no such commit.
   * @throws GitCommandFailedException when git fails for any other reason.
   */
  async findCommit(repositoryPath: string, revision: string): Promise<string | null> {
    const gitArguments = [
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `${revision}^{commit}`,
    ];
    const outcome = await this.runGit(repositoryPath, gitArguments, {});
    if (this.isRevisionMissing(outcome)) {
      return null;
    }
    this.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Runs one git command and fails unless it exits `0`.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments.
   * @param environment - variables the command needs on top of the fixed identity.
   * @returns once the command has succeeded.
   * @throws GitCommandFailedException when it does not.
   */
  async runSucceeding(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Promise<void> {
    const outcome = await this.runGit(repositoryPath, gitArguments, environment);
    this.assertSucceeded(repositoryPath, gitArguments, outcome);
  }

  /**
   * Runs one git command, fails unless it exits `0`, and returns what it printed.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments.
   * @returns stdout, trimmed.
   * @throws GitCommandFailedException when the command does not succeed.
   */
  async readSucceeding(repositoryPath: string, gitArguments: readonly string[]): Promise<string> {
    const outcome = await this.runGit(repositoryPath, gitArguments, {});
    this.assertSucceeded(repositoryPath, gitArguments, outcome);
    return outcome.stdout.trim();
  }

  /**
   * Writes a commit message as git stores it: the text, then a blank line and the trailers.
   *
   * @param message - the message's text and trailers.
   * @returns the full message.
   */
  formatCommitMessage(message: IGitCommitMessage): string {
    const trailerLines = message.trailers.map((trailer) => `${trailer.key}: ${trailer.value}`);
    return [message.text, ...(trailerLines.length === 0 ? [] : ['', ...trailerLines])].join('\n');
  }

  /**
   * Runs one git command in the repository, isolated, with no system config, `core.autocrlf=false`,
   * the repository marked safe, and the fixed identity.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments.
   * @param environment - variables the command needs on top of the fixed identity.
   * @param stdin - text written to the command's standard input; absent when it reads none.
   * @returns how the command ended.
   */
  runGit(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
    stdin?: string,
  ): Promise<IChildProcessOutcome> {
    return this.runner.run({ ...this.toRequest(repositoryPath, gitArguments, environment), stdin });
  }

  /**
   * Runs one git command that lists refs, commits, paths or trailers and must see all of it, as
   * {@link runGit} does but keeping up to {@link gitListLimitChars} characters instead of the short
   * output limit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments, such as `cherry <upstream> <head>`.
   * @param environment - variables the command needs on top of the fixed identity.
   * @returns how the command ended; `isOutputCut` when the list is longer than the limit.
   */
  runGitList(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Promise<IChildProcessOutcome> {
    return this.runner.run({
      ...this.toRequest(repositoryPath, gitArguments, environment),
      outputLimitChars: gitListLimitChars,
    });
  }

  /**
   * Runs one git command that prints a whole file, as {@link runGit} does but keeping up to
   * {@link gitFileLimitChars} characters instead of the list limit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments, such as `cat-file blob <commit>:<path>`.
   * @param environment - variables the command needs on top of the fixed identity.
   * @returns how the command ended; `isOutputCut` when the file is longer than the limit.
   */
  readFile(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Promise<IChildProcessOutcome> {
    return this.runner.run({
      ...this.toRequest(repositoryPath, gitArguments, environment),
      outputLimitChars: gitFileLimitChars,
    });
  }

  /**
   * Builds the request of one git command, isolated, with no system config, `core.autocrlf=false`,
   * the repository marked safe, the fixed identity and the list output limit.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments.
   * @param environment - variables the command needs on top of the fixed identity.
   * @returns the request, with no standard input.
   */
  private toRequest(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): IChildProcessRequest {
    return {
      command: this.gitExecutable,
      args: [
        ...lineEndingOverride,
        ...this.toSafeDirectoryOption(repositoryPath),
        ...userStateOverrides,
        ...gitArguments,
      ],
      cwd: repositoryPath,
      environment: {
        ...noSystemConfigEnvironment,
        ...stableLocaleEnvironment,
        ...gitIdentityEnvironment,
        ...environment,
      },
      timeoutMs: gitCommandTimeoutMs,
      outputLimitChars: gitOutputLimitChars,
      isEnvironmentIsolated: true,
    };
  }

  /**
   * Runs one read-only git command as the user's own git would: their environment, so their system
   * and global config are read, and no `core.autocrlf` pin.
   *
   * @param repositoryPath - the repository's working directory.
   * @param gitArguments - the subcommand and its arguments. Only for reading the user's settings:
   *   every other command must give the same result on every machine.
   * @returns how the command ended.
   */
  runGitAsUser(
    repositoryPath: string,
    gitArguments: readonly string[],
  ): Promise<IChildProcessOutcome> {
    return this.runner.run({
      command: this.gitExecutable,
      args: [...this.toSafeDirectoryOption(repositoryPath), ...gitArguments],
      cwd: repositoryPath,
      environment: stableLocaleEnvironment,
      timeoutMs: gitCommandTimeoutMs,
      outputLimitChars: gitOutputLimitChars,
      isEnvironmentIsolated: false,
    });
  }

  /** `-c safe.directory=<the repository>`, which trusts that one repository only. */
  private toSafeDirectoryOption(repositoryPath: string): readonly string[] {
    return ['-c', `safe.directory=${resolve(repositoryPath).replaceAll('\\', '/')}`];
  }

  /**
   * Fails unless a git command started and exited `0`.
   *
   * @param repositoryPath - the repository it ran in.
   * @param gitArguments - the subcommand and its arguments, for the message.
   * @param outcome - how it ended.
   * @throws GitCommandFailedException with the reason, when it did not succeed.
   */
  assertSucceeded(
    repositoryPath: string,
    gitArguments: readonly string[],
    outcome: IChildProcessOutcome,
  ): void {
    if (outcome.spawnError !== null) {
      throw new GitCommandFailedException(repositoryPath, gitArguments, outcome.spawnError);
    }
    if (outcome.timedOut) {
      throw new GitCommandFailedException(
        repositoryPath,
        gitArguments,
        `it ran longer than ${gitCommandTimeoutMs} ms`,
      );
    }
    if (outcome.exitCode !== 0) {
      const detail = outcome.stderr.trim();
      const reason = detail === '' ? `it exited ${String(outcome.exitCode)}` : detail;
      throw new GitCommandFailedException(repositoryPath, gitArguments, reason);
    }
  }

  /**
   * Stops git looking for a repository in the directories above `repositoryPath`, for a read that
   * must refuse a plain directory inside another repository rather than read that repository.
   *
   * @param repositoryPath - the directory a command runs in.
   * @returns the environment that pins discovery to that directory.
   */
  pinDiscovery(repositoryPath: string): Readonly<Record<string, string>> {
    return { GIT_CEILING_DIRECTORIES: dirname(resolve(repositoryPath)) };
  }

  /**
   * Tells a `rev-parse --verify --quiet` that found no such revision from one that failed.
   *
   * @param outcome - how the command ended.
   * @returns whether it ran and exited `1` with nothing on stderr.
   * @remarks
   * Public so a lookup that runs `rev-parse` in its own environment (`GitPathHistoryService`, which
   * pins discovery) reads the outcome by the same rule as {@link findCommit}.
   */
  isRevisionMissing(outcome: IChildProcessOutcome): boolean {
    return (
      outcome.spawnError === null &&
      !outcome.timedOut &&
      outcome.exitCode === revisionMissingExitCode &&
      outcome.stderr.trim() === ''
    );
  }
}
