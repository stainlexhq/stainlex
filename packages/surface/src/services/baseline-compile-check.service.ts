import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { GitRepositoryService } from '@stainlex/repo';
import {
  type IChildProcessOutcome,
  type IProcessRunner,
  type IToolchain,
  type IToolCommand,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { scratchSeedExclusions } from '../constants/scratch-seed.constant.js';
import { BaselineCheckUnavailableException } from '../exceptions/baseline-check-unavailable.exception.js';
import type { IBaselineCheckLimits } from '../interfaces/i-baseline-check-limits.js';
import type { IBaselineCheckRequest } from '../interfaces/i-baseline-check-request.js';
import type { IBaselineCommandScope } from '../interfaces/i-baseline-command-scope.js';
import type { IBaselineCompileOutcome } from '../interfaces/i-baseline-compile-outcome.js';
import type { IBaselineCompileRequest } from '../interfaces/i-baseline-compile-request.js';
import type { IBaselineTestFailure } from '../interfaces/i-baseline-test-failure.js';
import type { IScratchCheckRequest } from '../interfaces/i-scratch-check-request.js';
import type { IScratchCheckRun } from '../interfaces/i-scratch-check-run.js';
import type { IUnblamedFailureSource } from '../interfaces/i-unblamed-failure-source.js';
import type { IScratchFile } from '../interfaces/i-scratch-file.js';
import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import {
  buildPyrightMismatchDiagnostic,
  readPyrightVersion,
  resolveToolInvocation,
} from './baseline-check-invocation.js';
import {
  readBaselineTestFiles,
  toForwardSlashes,
  toScratchRelativePath,
} from './baseline-test-files.js';
import { compareOrdinal } from './surface-type-text.js';

/** What a scratch tree adds to its commands when the request names no scope. */
const noCommandScope: IBaselineCommandScope = { extraArgs: [], environment: {} };

/** How much of a failed command's output a no-test-to-blame failure keeps, from the end. */
const outputTailChars = 2_000;

/**
 * Orders two failures by file, then symbol (none first), then message.
 *
 * @param left - one failure.
 * @param right - the other.
 * @returns a negative number when `left` ranks first, a positive one when `right` does.
 */
function compareFailures(left: IBaselineTestFailure, right: IBaselineTestFailure): number {
  const keys: ReadonlyArray<readonly [string, string]> = [
    [left.testFile ?? '', right.testFile ?? ''],
    [left.symbol ?? '', right.symbol ?? ''],
    [left.message, right.message],
  ];
  const decided = keys.map(([a, b]) => compareOrdinal(a, b)).find((order) => order !== 0);
  return decided ?? 0;
}

/**
 * Keys a failure by its file, symbol and message, the identity under which a failure is kept once
 * and under which a head failure matches a base one. The symbol stands in for the rule: each reader
 * derives it from the rule and the message.
 *
 * @param failure - the failure.
 * @returns the key.
 */
function toFailureKey({ testFile, symbol, message }: IBaselineTestFailure): string {
  return JSON.stringify([testFile, symbol, message]);
}

/**
 * Writes files below a directory, creating the directories between.
 *
 * @param directory - the directory the files go under.
 * @param files - the files, with paths relative to it.
 */
async function writeScratchFiles(directory: string, files: readonly IScratchFile[]): Promise<void> {
  for (const file of files) {
    await mkdir(dirname(join(directory, file.path)), { recursive: true });
    await writeFile(join(directory, file.path), file.bytes);
  }
}

/**
 * Writes a tool's output without the scratch directories it ran in, so a message never names a
 * directory that is gone and the same failure reads alike on every machine.
 *
 * @param output - what a command printed.
 * @param directories - the directories the command ran in or read from.
 * @returns the output with each directory, in either separator and in any letter case (pyright
 *   prints `c:\…` for `C:\…`), written as `.`.
 */
function hideScratchDirectories(output: string, directories: readonly string[]): string {
  const toPattern = (path: string): RegExp =>
    new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return directories.reduce(
    (text, directory) =>
      text.replace(toPattern(directory), '.').replace(toPattern(toForwardSlashes(directory)), '.'),
    output,
  );
}

/**
 * The baseline compile check (F41; design §3.1.4): takes the SDK repository's baseline tests, lays
 * them over a new build's output in a scratch directory and runs the target's type-check commands.
 * A test that no longer type-checks is a break the surface diff may not see, such as a changed
 * parameter type that the surface models differently.
 *
 * @remarks
 * - Every process runs through `IProcessRunner` and `IToolchain`; git runs through
 *   `GitRepositoryService`. The new output and the repository are only read.
 * - Both scratch directories (the baseline's tree and the check's) are removed on every path,
 *   including a failed check.
 * - An error outside the baseline's test files, such as one in the new SDK's own code, is not a
 *   baseline failure and is not reported here; the build's own check step reports it.
 * - A test error the baseline has too, under the same file, symbol and message, is no break (M18
 *   decision H-2 (d)): the toolchain made it, not the change, as a newer pyright flagging the
 *   baseline's `contextlib.contextmanager` did for `diff --breaking HEAD HEAD`. So when the new
 *   output fails a test, the same commands run on the baseline with its own tests too, with the
 *   check-only configs built from the baseline's model (`baseConfigFiles`), never the new one's.
 */
export class BaselineCompileCheckService {
  /**
   * @param git - reads the baseline from the SDK repository.
   * @param runner - runs each check command.
   * @param toolchain - finds the executable of each command's toolchain.
   * @param limits - the time and output bounds of one command.
   */
  constructor(
    private readonly git: GitRepositoryService,
    private readonly runner: IProcessRunner,
    private readonly toolchain: IToolchain,
    private readonly limits: IBaselineCheckLimits,
  ) {}

  /**
   * Checks a target's baseline tests against a new build's output.
   *
   * @param request - the target, its reader, the repository, the new output and the commands.
   * @param collector - receives `Breaking/BaselineMissing` (a Note) when the repository has no
   *   baseline, one `Toolchain/VersionMismatch` (a Warning) when the check's pyright is not the
   *   pinned one, and one `Breaking/BaselineTestFailed` (an Error) per test failing on the new output
   *   alone.
   * @returns what was checked and what failed.
   * @throws BaselineCheckUnavailableException when a command cannot start or runs past its limit.
   * @throws ToolchainNotFoundException when a command's toolchain is not on the machine.
   * @throws BaselineCheckOutputUnreadableException when the reader cannot read a tool's output.
   * @throws GitCommandFailedException when git cannot run or the path is not a repository.
   */
  async check(
    request: IBaselineCompileRequest,
    collector: DiagnosticCollector,
  ): Promise<IBaselineCompileOutcome> {
    const baselineRevision = await this.git.findBaseline(
      request.repositoryPath,
      request.releaseBranch,
    );
    if (baselineRevision === null) {
      collector.add({
        code: 'Breaking/BaselineMissing',
        severity: DiagnosticSeverity.note,
        message: `The ${request.target} SDK repository has no baseline to check, so its breaking changes are not compared.`,
        location: { spec: null, config: null, surface: null },
        target: request.target,
        fix: null,
      });
      return { baselineRevision, checkedFiles: [], failures: [] };
    }
    const baselineDirectory = await mkdtemp(join(tmpdir(), 'stainlex-baseline-tree-'));
    try {
      await this.git.archiveRevision(request.repositoryPath, baselineRevision, baselineDirectory);
      const outcome = await this.checkDirectory(request, baselineDirectory, collector);
      return { ...outcome, baselineRevision };
    } finally {
      await rm(baselineDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Checks a target's baseline tests, read from a directory, against a new build's output, and
   * reports only the failures the baseline's own tree does not have. The directory is only read: it
   * may be an earlier build's output, so no repository is needed.
   *
   * @param request - the target, its reader, the new output and the commands.
   * @param baselineDirectory - the directory holding the baseline's tree with its tests (the base
   *   output, or the SDK repository's baseline), which the same commands check, with the request's
   *   `baseConfigFiles`, when the new output fails a test.
   * @param collector - receives one `Toolchain/VersionMismatch` (a Warning) when the check's pyright
   *   is not the pinned one, and one `Breaking/BaselineTestFailed` (an Error) per test failing on the
   *   new output alone.
   * @returns what was checked and what failed on the new output alone; `baselineRevision` is `null`.
   * @throws BaselineCheckUnavailableException when a command cannot start or runs past its limit.
   * @throws ToolchainNotFoundException when a command's toolchain is not on the machine.
   * @throws BaselineCheckOutputUnreadableException when the reader cannot read a tool's output.
   */
  async checkDirectory(
    request: IBaselineCheckRequest,
    baselineDirectory: string,
    collector: DiagnosticCollector,
  ): Promise<IBaselineCompileOutcome> {
    const files = await readBaselineTestFiles(baselineDirectory, request.reader.baselineTests);
    await this.warnOnUnpinnedPyright(request, collector);
    const headFailures = await this.listFailuresOver(request, request.newOutputDirectory, files);
    const failures = await this.dropBaseFailures(request, baselineDirectory, files, headFailures);
    for (const failure of failures) {
      collector.add({
        code: 'Breaking/BaselineTestFailed',
        severity: DiagnosticSeverity.error,
        message: this.describeFailure(failure),
        location: { spec: null, config: null, surface: null },
        target: request.target,
        fix: null,
      });
    }
    return { baselineRevision: null, checkedFiles: files.map((file) => file.path), failures };
  }

  /**
   * Lists a target's baseline tests, read from a directory, that fail against a new build's output,
   * whether or not the baseline's own tree fails them too, and raises nothing: for a caller that
   * compares against the baseline itself, as `adopt`'s parity check 1 does.
   *
   * @param request - the target, its reader, the new output and the commands.
   * @param baselineDirectory - the directory holding the baseline's tree.
   * @returns the failing tests, each once, sorted by file, symbol and message.
   * @throws BaselineCheckUnavailableException when a command cannot start or runs past its limit.
   * @throws ToolchainNotFoundException when a command's toolchain is not on the machine.
   * @throws BaselineCheckOutputUnreadableException when the reader cannot read a tool's output.
   */
  async listTestFailures(
    request: IBaselineCheckRequest,
    baselineDirectory: string,
  ): Promise<IBaselineTestFailure[]> {
    const files = await readBaselineTestFiles(baselineDirectory, request.reader.baselineTests);
    return this.listFailuresOver(request, request.newOutputDirectory, files);
  }

  /**
   * Runs commands in a scratch directory: a seed copied in, files written over it, then each command
   * in order, in the scratch directory or, when the request builds check-only configs, in a second
   * directory that holds them. Both are removed whether or not a command fails.
   *
   * @param request - the seed, the files and the commands.
   * @returns the directory's path (already removed) and one outcome per command.
   * @throws ToolchainNotFoundException when a command's toolchain is not on the machine.
   * @throws BaselineCheckUnavailableException when a package bin is not installed.
   */
  async runInScratch(request: IScratchCheckRequest): Promise<IScratchCheckRun> {
    const scratchDirectory = await mkdtemp(join(tmpdir(), 'stainlex-baseline-check-'));
    const configDirectory = await mkdtemp(join(tmpdir(), 'stainlex-baseline-config-'));
    try {
      if (request.seedDirectory !== null) {
        await cp(request.seedDirectory, scratchDirectory, {
          recursive: true,
          filter: (source) => !scratchSeedExclusions.includes(basename(source)),
        });
      }
      await writeScratchFiles(scratchDirectory, request.files);
      const configFiles = request.buildConfigFiles?.(scratchDirectory, configDirectory) ?? [];
      await writeScratchFiles(configDirectory, configFiles);
      const commandDirectory = configFiles.length === 0 ? scratchDirectory : configDirectory;
      const testFiles = request.files.map((file) => file.path);
      const scope = (await request.commandScope?.(scratchDirectory, testFiles)) ?? noCommandScope;
      const outcomes = await this.runCommands(request.commands, commandDirectory, scope);
      return { scratchDirectory, commandDirectory, outcomes };
    } finally {
      await rm(scratchDirectory, { recursive: true, force: true });
      await rm(configDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Raises one `Toolchain/VersionMismatch` Warning when the request checks with pyright and the
   * pyright found is not the pinned one (M18 decision H-2 (d)): the check still runs on it, and the
   * Warning says why its errors may differ from the pinned version's.
   *
   * @param request - the target the Warning names, and the commands, read for a pyright one.
   * @param collector - receives the Warning.
   * @throws ToolchainNotFoundException when pyright is not on the machine.
   */
  private async warnOnUnpinnedPyright(
    request: IBaselineCheckRequest,
    collector: DiagnosticCollector,
  ): Promise<void> {
    if (!request.checkCommands.some(({ toolchain }) => toolchain === ToolchainKind.pyright)) {
      return;
    }
    const foundVersion = await readPyrightVersion(this.toolchain, this.runner, this.limits);
    const warning = buildPyrightMismatchDiagnostic(request.target, foundVersion);
    if (warning !== null) {
      collector.add(warning);
    }
  }

  /**
   * Lays test files over a seed in a scratch directory, runs the request's commands there and lists
   * the failures in those files.
   *
   * @param request - the reader, the commands, how they are scoped and the check-only configs built
   *   for the seed's model (the base run passes its `baseConfigFiles` here).
   * @param seedDirectory - the SDK the tests are checked against: the new output or the base's.
   * @param files - the baseline's test files.
   * @returns the failing tests, each once, sorted by file, symbol and message.
   */
  private async listFailuresOver(
    request: IBaselineCheckRequest,
    seedDirectory: string,
    files: readonly IScratchFile[],
  ): Promise<IBaselineTestFailure[]> {
    const run = await this.runInScratch({
      seedDirectory,
      files,
      buildConfigFiles: request.buildConfigFiles,
      commands: request.checkCommands,
      commandScope: request.commandScope,
    });
    return this.listFailures(request, run, new Set(files.map((file) => file.path)));
  }

  /**
   * Drops the new output's failures that the baseline has too, under the same file, symbol and
   * message. The baseline check runs only when the new output fails a test, so a clean check costs
   * no second run. A failure with no file (a crash, a config error) is never dropped.
   *
   * @remarks
   * - The baseline runs with the check-only configs built from its own model (`baseConfigFiles`),
   *   never the new output's: those name the new package, so laid over the baseline they would fail
   *   it the way they fail the new output (a renamed TypeScript package) and excuse a real break.
   *   With the base's configs a renamed package fails the baseline differently or not at all, so the
   *   new output's failure stays. Every target is compared: Python's and Go's builders build no
   *   files, so their runs are the plain scratch-directory runs.
   * - The cost: a target whose new output fails any baseline test runs its commands a second time
   *   (TypeScript a second full `tsc`), each under the same per-command time and output limits. A
   *   clean new output costs no second run.
   * - A baseline run that cannot start, runs past its limit or prints output the reader cannot read
   *   aborts the target with the exception below; it never falls back to reporting the new output's
   *   failures unfiltered, so a broken comparison is never mistaken for a clean one.
   *
   * @param request - the reader, the commands, how they are scoped and the base's check-only configs.
   * @param baselineDirectory - the baseline's tree, with its tests.
   * @param files - the baseline's test files.
   * @param headFailures - what the new output fails.
   * @returns the failures the baseline does not have, in their order.
   * @throws BaselineCheckUnavailableException when the baseline run cannot start or runs past its limit.
   * @throws BaselineCheckOutputUnreadableException when the reader cannot read the baseline run's output.
   */
  private async dropBaseFailures(
    request: IBaselineCheckRequest,
    baselineDirectory: string,
    files: readonly IScratchFile[],
    headFailures: readonly IBaselineTestFailure[],
  ): Promise<IBaselineTestFailure[]> {
    if (!headFailures.some(({ testFile }) => testFile !== null)) {
      return [...headFailures];
    }
    const baseRequest = { ...request, buildConfigFiles: request.baseConfigFiles };
    const baseFailures = await this.listFailuresOver(baseRequest, baselineDirectory, files);
    const baseKeys = new Set(baseFailures.map(toFailureKey));
    return headFailures.filter(
      (failure) => failure.testFile === null || !baseKeys.has(toFailureKey(failure)),
    );
  }

  /**
   * Runs each command in order in a directory, with its own variables (`IToolCommand.env`) under the
   * scope's; every one runs whatever the earlier ones did.
   *
   * @param commands - the commands.
   * @param directory - where they run.
   * @param scope - the arguments and variables the scratch tree adds to each.
   * @returns one outcome per command.
   * @throws ToolchainNotFoundException when a command's toolchain is not on the machine.
   * @throws BaselineCheckUnavailableException when a package bin is not installed.
   */
  private async runCommands(
    commands: readonly IToolCommand[],
    directory: string,
    scope: IBaselineCommandScope,
  ): Promise<IChildProcessOutcome[]> {
    const outcomes: IChildProcessOutcome[] = [];
    for (const command of commands) {
      const invocation = resolveToolInvocation(this.toolchain, command);
      const variables = (command.env ?? []).map(({ name, value }) => [name, value] as const);
      outcomes.push(
        await this.runner.run({
          command: invocation.executable,
          args: [...invocation.args, ...scope.extraArgs],
          cwd: directory,
          environment: { ...Object.fromEntries(variables), ...scope.environment },
          timeoutMs: this.limits.timeoutMs,
          outputLimitChars: this.limits.outputLimitChars,
          isEnvironmentIsolated: false,
        }),
      );
    }
    return outcomes;
  }

  /**
   * Reads each command's output through the target's reader and keeps the failures in the baseline's
   * test files, each once, sorted by file, symbol and message.
   *
   * @throws BaselineCheckUnavailableException when a command did not start or timed out.
   */
  private listFailures(
    request: IBaselineCheckRequest,
    run: IScratchCheckRun,
    testFiles: ReadonlySet<string>,
  ): IBaselineTestFailure[] {
    const failureByKey = new Map<string, IBaselineTestFailure>();
    run.outcomes.forEach((outcome, index) => {
      const executable = request.checkCommands[index]?.command ?? 'a check command';
      this.assertCommandRan(executable, outcome);
      const parsed = this.readFailures(request.reader, run, outcome.output);
      const failures = parsed.filter(({ testFile }) => testFiles.has(testFile ?? ''));
      if (outcome.exitCode !== 0 && failures.length === 0) {
        failures.push(this.describeUnblamedFailure(executable, outcome, { run, parsed }));
      }
      for (const failure of failures) {
        failureByKey.set(toFailureKey(failure), failure);
      }
    });
    return [...failureByKey.values()].sort(compareFailures);
  }

  /**
   * Refuses a command that did not run to completion.
   *
   * @param executable - the command's name.
   * @param outcome - how it ended.
   * @throws BaselineCheckUnavailableException when it did not start or timed out.
   */
  private assertCommandRan(executable: string, outcome: IChildProcessOutcome): void {
    if (outcome.spawnError !== null || outcome.timedOut) {
      throw new BaselineCheckUnavailableException(
        executable,
        outcome.spawnError ?? 'it ran past its time limit',
      );
    }
  }

  /**
   * Reads one command's output through the target's reader, each failure's file made relative to the
   * scratch directory and its message free of the scratch directories.
   *
   * @param reader - the target's reader.
   * @param run - the check, whose command directory printed paths are relative to.
   * @param output - what the command printed.
   * @returns the failures, in any file, possibly none.
   */
  private readFailures(
    reader: ISurfaceReader,
    run: IScratchCheckRun,
    output: string,
  ): IBaselineTestFailure[] {
    return reader.parseCheckFailures(output).map((parsed) => ({
      ...parsed,
      message: hideScratchDirectories(parsed.message, [run.commandDirectory, run.scratchDirectory]),
      testFile:
        parsed.testFile === null
          ? ''
          : toScratchRelativePath(
              resolve(run.commandDirectory, parsed.testFile),
              run.scratchDirectory,
            ),
    }));
  }

  /**
   * Builds the failure of a command that exited non-zero with no error in a baseline test file, so a
   * crash, a config error or an error in the new SDK's own code never passes.
   *
   * @param executable - the command's name.
   * @param outcome - how it ended.
   * @param source - the check, whose directories the quoted output no longer names, and the errors
   *   the reader parsed from its output.
   * @returns a failure with no file: the exit code and the parsed errors, sorted, so the message is
   *   the same on every run (P3; a raw output carries timings and scratch paths); the tail of the
   *   output only when the reader parsed none (a crash or a config error).
   */
  private describeUnblamedFailure(
    executable: string,
    outcome: IChildProcessOutcome,
    { run, parsed }: IUnblamedFailureSource,
  ): IBaselineTestFailure {
    const opening = `${executable} exited ${String(outcome.exitCode)} with no failing baseline test`;
    if (parsed.length > 0) {
      const errors = parsed
        .map(({ testFile, message }) => `${testFile ?? ''}: ${message}`)
        .sort()
        .join('; ');
      const count = `${String(parsed.length)} error${parsed.length === 1 ? '' : 's'}`;
      return {
        testFile: null,
        symbol: null,
        message: `${opening}; ${count} in files that are no baseline test: ${errors.slice(0, outputTailChars)}`,
      };
    }
    const output = hideScratchDirectories(outcome.output, [
      run.commandDirectory,
      run.scratchDirectory,
    ]);
    return {
      testFile: null,
      symbol: null,
      message: `${opening}: ${output.slice(-outputTailChars)}`,
    };
  }

  /**
   * Writes a failure as the diagnostic's message, naming the test file and the symbol. A check that
   * failed with no test to blame (a crash, a config error, an error in the new SDK's own code) has
   * no file, and its message says what the command printed.
   *
   * @param failure - the failing test, or the failed check.
   * @returns the message.
   */
  private describeFailure(failure: IBaselineTestFailure): string {
    if (failure.testFile === null) {
      return `The baseline check failed outside the baseline tests: ${failure.message}`;
    }
    const symbol = failure.symbol === null ? '' : ` (symbol ${failure.symbol})`;
    return `The baseline test ${toForwardSlashes(failure.testFile)}${symbol} no longer type-checks against the new output: ${failure.message}`;
  }
}
