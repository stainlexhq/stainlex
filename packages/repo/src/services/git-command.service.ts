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
import { PartialCloneOfflineException } from '../exceptions/partial-clone-offline.exception.js';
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

/**
 * Set on every command of an offline run that names no remote, so git cannot fetch the objects a partial clone lacks:
 * every transport is refused, by every git version.
 *
 * @remarks
 * Not `GIT_NO_LAZY_FETCH=1`: only git 2.45 and later know it, and with it a missing object reads as an absent path or
 * revision (`cat-file -t` in a treeless clone says the path does not exist), so a caller would answer wrongly. A
 * refused transport always prints {@link refusedFetchPattern}.
 */
const noTransportEnvironment: Readonly<Record<string, string>> = { GIT_ALLOW_PROTOCOL: 'none' };

/** The subcommands that reach a remote because their caller asked for it (`build --push`), offline or not. */
const transportSubcommands: readonly string[] = ['clone', 'fetch', 'ls-remote', 'push'];

/**
 * The subcommands that change the repository because the user asked for it, so the programs its owner set up run:
 * hooks, and on `add` the filters a commit needs. Every other subcommand only reads (or fills an index or a directory
 * of stainlex's own), and {@link noProgramOverrides} applies to it.
 *
 * @remarks
 * `mv` and `rm` are left out on purpose, though they write: only an import runs them, they start no safety check
 * (`pre-commit`, `pre-push`), and an agent can start an import by calling `init` (M11).
 */
const writingSubcommands: readonly string[] = [
  'add',
  'branch',
  'cherry-pick',
  'clone',
  'commit',
  'fetch',
  'init',
  'push',
  'revert',
  'update-index',
  'update-ref',
  'worktree',
];

/**
 * Set on every command that only reads, online or offline, so git starts no program the repository's own config names: a hook, an fsmonitor, or the `gpg` a signature check runs. An agent's `diff` must not
 * run someone else's code (M11 lane C, finding FR-1).
 *
 * @remarks
 * - `/dev/null` is no directory on any platform, so no hook is found, on Windows too (checked with git 2.50).
 * - Not listed, because a command here never reaches them: a pager and an editor need a terminal, and `ssh`, a proxy
 *   and a credential helper belong to a transport, which {@link noTransportEnvironment} refuses.
 */
const noProgramOverrides: readonly string[] = [
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'log.showSignature=false',
];

/** The subcommands that would run an external diff or a textconv program, and the options that stop them. */
const patchSubcommands: readonly string[] = ['diff', 'log'];
const noDiffProgramOptions: readonly string[] = ['--no-ext-diff', '--no-textconv'];

/** The settings of a content filter that name a program, or say that it must succeed. */
const filterSettings: readonly string[] = ['clean', 'smudge', 'process'];

/** Reads the name out of a filter's config key: `filter.lfs.smudge` is `lfs`. */
const filterKeyPattern = /^filter\.(.+)\.[^.]+$/su;

/** What git prints when it needs an object a partial clone lacks and {@link noTransportEnvironment} stops the fetch. */
const refusedFetchPattern =
  /transport '[^']+' not allowed|could not fetch \S+ from promisor remote/u;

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
 * - A command that only reads runs no program the repository configures: no hook, no fsmonitor, no external diff, no
 *   textconv ({@link noProgramOverrides}). Content filters stay on online, because Git LFS files need theirs; in an
 *   offline run a reading command runs none, so an LFS file reads as its pointer.
 * - In an offline run (`IProcessRunner.isOffline`) no command fetches the objects a partial clone lacks; needing one
 *   is a {@link PartialCloneOfflineException}.
 */
export class GitCommandService {
  private readonly filterNamesByRepository = new Map<string, Promise<readonly string[]>>();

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
    return this.launch(repositoryPath, gitArguments, environment, { stdin });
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
    return this.launch(repositoryPath, gitArguments, environment, {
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
    return this.launch(repositoryPath, gitArguments, environment, {
      outputLimitChars: gitFileLimitChars,
    });
  }

  /**
   * Starts one git command, and refuses its outcome when an offline run lacked an object it needed.
   *
   * @param repositoryPath - the repository it runs in.
   * @param gitArguments - the subcommand and its arguments.
   * @param environment - variables the command needs on top of the fixed identity.
   * @param options - the standard input and the output limit, where they differ from the default.
   * @returns how the command ended.
   * @throws PartialCloneOfflineException when the run is offline and the object was never downloaded.
   */
  private async launch(
    repositoryPath: string,
    gitArguments: readonly string[],
    environment: Readonly<Record<string, string>>,
    options: Partial<Pick<IChildProcessRequest, 'stdin' | 'outputLimitChars'>>,
  ): Promise<IChildProcessOutcome> {
    const isWriting = writingSubcommands.includes(this.findSubcommand(gitArguments));
    const filterNames =
      this.runner.isOffline === true && !isWriting
        ? await this.listFilterNames(repositoryPath)
        : [];
    const outcome = await this.runner.run({
      ...this.toRequest(repositoryPath, gitArguments, {
        ...environment,
        ...this.toFilterOffEnvironment(filterNames, environment),
      }),
      ...options,
    });
    if (this.runner.isOffline === true && refusedFetchPattern.test(outcome.stderr)) {
      throw new PartialCloneOfflineException(repositoryPath);
    }
    return outcome;
  }

  /**
   * The content filters a repository's config names, read once per repository.
   *
   * @param repositoryPath - the repository; a directory that is none has no filter.
   * @returns each filter's name.
   */
  private listFilterNames(repositoryPath: string): Promise<readonly string[]> {
    const known = this.filterNamesByRepository.get(repositoryPath);
    if (known !== undefined) {
      return known;
    }
    const listArguments = ['config', '--name-only', '-z', '--get-regexp', '^filter\\.'];
    const names = this.runner
      .run(this.toRequest(repositoryPath, listArguments, {}))
      .then(({ stdout }) => [
        ...new Set(
          stdout.split('\0').flatMap((key) => filterKeyPattern.exec(key)?.slice(1, 2) ?? []),
        ),
      ]);
    this.filterNamesByRepository.set(repositoryPath, names);
    return names;
  }

  /**
   * The variables that turn content filters off for one command, so each file is read as it is stored.
   *
   * @param filterNames - the filters.
   * @param environment - the command's own variables, whose `GIT_CONFIG_*` settings are kept.
   * @returns `GIT_CONFIG_*` variables, which, unlike `-c`, take a filter name holding any character.
   */
  private toFilterOffEnvironment(
    filterNames: readonly string[],
    environment: Readonly<Record<string, string>>,
  ): Readonly<Record<string, string>> {
    const settings = filterNames.flatMap((name) => [
      ...filterSettings.map((setting) => [`filter.${name}.${setting}`, ''] as const),
      [`filter.${name}.required`, 'false'] as const,
    ]);
    if (settings.length === 0) {
      return {};
    }
    const first = Number(environment.GIT_CONFIG_COUNT ?? '0');
    return Object.fromEntries([
      ['GIT_CONFIG_COUNT', String(first + settings.length)],
      ...settings.flatMap(([key, value], index) => [
        [`GIT_CONFIG_KEY_${String(first + index)}`, key],
        [`GIT_CONFIG_VALUE_${String(first + index)}`, value],
      ]),
    ]) as Readonly<Record<string, string>>;
  }

  /** The subcommand of a command line, after any `-c <key>=<value>`. */
  private findSubcommand(gitArguments: readonly string[]): string {
    return (
      gitArguments.find(
        (argument, index) => argument !== '-c' && gitArguments[index - 1] !== '-c',
      ) ?? ''
    );
  }

  /**
   * Adds what stops git starting the repository's own programs: {@link noProgramOverrides}, and after `diff` and `log`
   * {@link noDiffProgramOptions}.
   *
   * @param gitArguments - the subcommand and its arguments.
   * @returns the arguments; a writing command keeps its own, offline too: a `pre-push` hook is its owner's safety check.
   */
  private withoutPrograms(gitArguments: readonly string[]): readonly string[] {
    const subcommand = this.findSubcommand(gitArguments);
    if (writingSubcommands.includes(subcommand)) {
      return gitArguments;
    }
    const afterSubcommand = gitArguments.indexOf(subcommand) + 1;
    return [
      ...noProgramOverrides,
      ...gitArguments.slice(0, afterSubcommand),
      ...(patchSubcommands.includes(subcommand) ? noDiffProgramOptions : []),
      ...gitArguments.slice(afterSubcommand),
    ];
  }

  /**
   * The variables that keep one command of an offline run from fetching what it was not asked to.
   *
   * @param gitArguments - the subcommand and its arguments, after any `-c <key>=<value>`.
   * @returns none when the run is online, or the command names a remote.
   */
  private resolveOfflineEnvironment(
    gitArguments: readonly string[],
  ): Readonly<Record<string, string>> {
    if (this.runner.isOffline !== true) {
      return {};
    }
    return transportSubcommands.includes(this.findSubcommand(gitArguments))
      ? {}
      : noTransportEnvironment;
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
        ...this.withoutPrograms(gitArguments),
      ],
      cwd: repositoryPath,
      environment: {
        ...noSystemConfigEnvironment,
        ...stableLocaleEnvironment,
        ...gitIdentityEnvironment,
        ...environment,
        ...this.resolveOfflineEnvironment(gitArguments),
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
