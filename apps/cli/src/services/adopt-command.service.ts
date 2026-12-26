import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { IAdoptOutcome, IAdoptRequest } from '@stainlex/core';
import type { Command } from 'commander';

import { botIdentityPattern } from '../constants/adopt-command.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IAdoptCommandOptions } from '../interfaces/i-adopt-command-options.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import { AdoptReporterService } from './adopt-reporter.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex adopt` to the program (F46, F42), calling the pipeline, printing what it found and
 * recording its exit code on the run.
 */
export class AdoptCommandService {
  /** Prints the outcome, pretty or as the JSON report. */
  private readonly adoptReporterService: AdoptReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(diagnosticsReporterService: DiagnosticsReporterService) {
    this.adoptReporterService = new AdoptReporterService(diagnosticsReporterService);
  }

  /**
   * Adds `adopt <repo> --frozen-at <time>`: adopts the Stainless-generated repository in a scratch
   * clone, `.stainlex/adopt/<repo-name>/` under where stainlex was run (M7 design �3.3), and prints
   * the adoption report: pretty, or under `--format json` the report with `schemaVersion`. Steps 0
   * to 4 always run as far as the repository allows; `--bot-identity` commits G1 and integrates D
   * (steps 5 and 6); `--push` pushes G1 and N1 and opens the adoption PR (step 9). `--resume` acts
   * on the adoption a run recorded in that clone (a merged conflict review, a push the forge
   * failed); `--rollback` undoes it (M7 appendix �C).
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the command calls the pipeline for and records its exit code on.
   * @remarks
   * Exits `1` on any unsuppressed Error or Fatal, so an unpinned run fails unless a reasoned
   * `diagnostics.ignored` entry for `Adoption/InputsUnpinned` confirms it, and with the code of the
   * push's own failure, printed after the report. Exits `2` for a missing or invalid `--frozen-at`
   * (not needed with `--resume` or `--rollback`), only one of `--spec` and `--config`, an invalid
   * `--bot-identity`, `--push` without `--bot-identity`, `--resume` with `--rollback`, a repository
   * that is dirty or lost commits, or a scratch clone that exists or would lie inside the
   * repository. The repository itself is never written; only `--push` and `--rollback` write to its
   * remote, never by force.
   */
  register(program: Command, commandRun: ICommandRun): void {
    program
      .command('adopt')
      .summary(
        'Adopt a Stainless-generated SDK repository: regenerate its baseline in a scratch clone, classify the drift, commit and verify the adoption, and with --push publish it (F46).',
      )
      .description(
        'Takes over an SDK repository that Stainless generated. Use it to move a published SDK to stainlex with its custom code intact. It regenerates the baseline in a scratch clone under `.stainlex/adopt/<repo-name>/`, classifies the drift, commits and verifies the adoption, and with `--push` publishes it. The repository itself is never written. Only `--push` and `--rollback` write to its remote, and never by force.',
      )
      .argument('<repo>', 'the Stainless-generated repository: a clone or a git clone --mirror')
      .option('--frozen-at <time>', 'when Stainless was frozen, as an ISO 8601 time (required)')
      .option(
        '--config-repo <path>',
        "the config's repository, to date-pair the inputs of a repo whose .stats.yml has no hashes",
      )
      .option(
        '--transformed-spec <path>',
        "the exported transformed spec, compared with stainlex's (location UNCONFIRMED)",
      )
      .option(
        '--bot-identity <identity>',
        "the adoption commit's author, the customer's codegen bot, as 'Name <email>'",
      )
      .option('--push', 'push the adoption and open its pull request', false)
      .option('--resume', 'resume the adoption recorded in the scratch clone', false)
      .option('--rollback', 'roll back the adoption recorded in the scratch clone', false)
      .action(async (repo: string, options: IAdoptCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await this.runAdoption(commandRun, [repo, options, command]);
        commandRun.exitCode = outcome.isFailing ? ExitCode.failed : ExitCode.success;
        this.adoptReporterService.reportAdopt(
          outcome,
          globals.format,
          `stainlex adopt ${repo} --resume --push`,
          globals,
        );
        const refusal = outcome.run.preconditions?.refusal ?? outcome.pushFailure;
        if (refusal !== null) {
          throw refusal;
        }
      });
  }

  /**
   * Calls the pipeline method the flags name: `adopt`, `--resume` or `--rollback`.
   *
   * @param commandRun - the run, which holds the pipeline and where stainlex was run.
   * @param invocation - the repository argument, the flags and the command.
   * @returns the outcome.
   * @throws CommanderError, a usage error (exit `2`), for flags that do not go together.
   */
  private runAdoption(
    commandRun: ICommandRun,
    [repo, options, command]: readonly [string, IAdoptCommandOptions, Command],
  ): Promise<IAdoptOutcome> {
    const { startDirectory, stainlexCore } = commandRun;
    const repositoryPath = resolve(startDirectory, repo);
    if (options.resume && options.rollback) {
      this.failUsage(command, 'adopt takes --resume or --rollback, not both.');
    }
    if (options.resume || options.rollback) {
      this.assertNoFreshFlags(command, options);
      const recorded = { repositoryPath, startDirectory, isPushing: options.push };
      return options.resume
        ? stainlexCore.resumeAdoption(recorded)
        : stainlexCore.rollBackAdoption(recorded);
    }
    const globals = command.optsWithGlobals<ICliOptions>();
    const botIdentity = this.parseBotIdentity(command, options.botIdentity);
    if (options.push && botIdentity === null) {
      this.failUsage(command, "adopt --push needs --bot-identity, the adoption commit's author.");
    }
    return stainlexCore.adopt({
      repositoryPath,
      startDirectory,
      frozenAt: this.parseFrozenAt(command, options.frozenAt),
      candidateSources: this.toCandidateSources(command, globals, startDirectory),
      configRepositoryPath: this.resolveInputPath(command, startDirectory, [
        '--config-repo',
        options.configRepo,
      ]),
      transformedSpecPath: this.resolveInputPath(command, startDirectory, [
        '--transformed-spec',
        options.transformedSpec,
      ]),
      botIdentity,
      isPushing: options.push,
    });
  }

  /**
   * Refuses, under `--resume` or `--rollback`, a flag only a fresh adoption reads, and `--push`
   * under `--rollback`, so no flag is silently ignored (P1).
   *
   * @param command - the command, which reports the usage error.
   * @param options - the command's own flags.
   * @throws CommanderError, a usage error (exit `2`), naming the first such flag.
   */
  private assertNoFreshFlags(command: Command, options: IAdoptCommandOptions): void {
    const globals = command.optsWithGlobals<ICliOptions>();
    const mode = options.resume ? '--resume' : '--rollback';
    const flags: ReadonlyArray<readonly [string, boolean]> = [
      ['--frozen-at', options.frozenAt !== undefined],
      ['--bot-identity', options.botIdentity !== undefined],
      ['--config-repo', options.configRepo !== undefined],
      ['--transformed-spec', options.transformedSpec !== undefined],
      ['--spec', globals.spec.length > 0],
      ['--config', globals.config !== undefined],
      ['--push', options.rollback && options.push],
    ];
    const given = flags.find(([, isGiven]) => isGiven)?.[0];
    if (given !== undefined) {
      this.failUsage(
        command,
        `adopt ${mode} acts on the recorded adoption and does not take ${given}; drop it.`,
      );
    }
  }

  /**
   * Reads `--bot-identity`.
   *
   * @param command - the command, which reports the usage error.
   * @param identity - the flag's text, or `undefined` when it was not given.
   * @returns the name and email, or `null` when the flag was not given.
   * @throws CommanderError, a usage error (exit `2`), when it is not `Name <email>`.
   */
  private parseBotIdentity(
    command: Command,
    identity: string | undefined,
  ): IAdoptRequest['botIdentity'] {
    if (identity === undefined) {
      return null;
    }
    const match = botIdentityPattern.exec(identity);
    const [, name, email] = match ?? [];
    if (name === undefined || email === undefined) {
      return this.failUsage(
        command,
        `adopt --bot-identity takes 'Name <email>', such as 'acme-codegen[bot] <codegen@example.invalid>', not ${identity}.`,
      );
    }
    return { name, email };
  }

  /**
   * Reports a usage error.
   *
   * @param command - the command.
   * @param message - what is wrong, without the `error: ` prefix.
   * @throws CommanderError, exit `2`.
   */
  private failUsage(command: Command, message: string): never {
    return command.error(`error: ${message}`, {
      exitCode: ExitCode.usage,
      code: 'stainlex.adoptUsage',
    });
  }

  /**
   * Resolves an input path flag against where stainlex was run, refusing one that names nothing,
   * so a mistyped path never reads as a flag left out (P1).
   *
   * @param command - the command, which reports the usage error.
   * @param startDirectory - where stainlex was run.
   * @param flagAndPath - the flag's name, for the message, and its text (`undefined` when not given).
   * @returns the absolute path, or `null` when the flag was not given.
   * @throws CommanderError, a usage error (exit `2`) naming the path, when nothing is there.
   */
  private resolveInputPath(
    command: Command,
    startDirectory: string,
    [flag, path]: readonly [string, string | undefined],
  ): string | null {
    if (path === undefined) {
      return null;
    }
    const absolutePath = resolve(startDirectory, path);
    if (!existsSync(absolutePath)) {
      command.error(`error: adopt ${flag} names ${path}, which does not exist.`, {
        exitCode: ExitCode.usage,
        code: 'stainlex.adoptInputPath',
      });
    }
    return absolutePath;
  }

  /**
   * Reads the ladder's candidate from the global `--spec` and `--config`.
   *
   * @param command - the command, which reports the usage error.
   * @param globals - the global flags.
   * @param startDirectory - where stainlex was run, which the flags' paths are relative to.
   * @returns the sources, or `null` when neither flag was given.
   * @throws CommanderError, a usage error (exit `2`), when only one of them was given: rung 1 takes
   *   both from the export, and a discovered half would pair an exported file with a local one.
   */
  private toCandidateSources(
    command: Command,
    globals: ICliOptions,
    startDirectory: string,
  ): IAdoptRequest['candidateSources'] {
    const hasSpec = globals.spec.length > 0;
    const hasConfig = globals.config !== undefined;
    if (!hasSpec && !hasConfig) {
      return null;
    }
    if (!hasSpec || !hasConfig) {
      command.error('error: adopt takes --spec and --config together, both from the export.', {
        exitCode: ExitCode.usage,
        code: 'stainlex.adoptCandidate',
      });
    }
    return {
      startDirectory,
      configOverride: globals.config ?? null,
      specOverrides: globals.spec,
      isVerbose: globals.verbose,
      allowRemoteRefs: globals.allowRemoteRefs,
    };
  }

  /**
   * Reads `--frozen-at`.
   *
   * @param command - the command, which reports the usage error.
   * @param frozenAt - the flag's text, or `undefined` when it was not given.
   * @returns the time.
   * @throws CommanderError, a usage error (exit `2`), when the flag is missing or not a time.
   */
  private parseFrozenAt(command: Command, frozenAt: string | undefined): Date {
    const time = new Date(frozenAt ?? Number.NaN);
    if (Number.isNaN(time.getTime())) {
      command.error(
        'error: adopt needs --frozen-at <time>, an ISO 8601 time such as 2026-11-13T09:00:00Z.',
        {
          exitCode: ExitCode.usage,
          code: 'stainlex.adoptFrozenAt',
        },
      );
    }
    return time;
  }
}
