import type { IPostmanConverterSetupOutcome } from '@stainlex/postman';
import type { Command } from 'commander';

import { postmanDefaultOutputDirectory } from '../constants/postman-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IPostmanGenerateCommandOptions } from '../interfaces/i-postman-generate-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { MonitorCommandService } from './monitor-command.service.js';
import { PostmanReporterService } from './postman-reporter.service.js';
import { PostmanPushCommandService } from './postman-push-command.service.js';

/**
 * Adds the `stainlex postman` command group to the program (F49, design §2.4): `setup`, `generate` and `push`.
 *
 * @remarks
 * Every subcommand calls `IStainlexCore.postman`. A refusal is a `DomainException` (`Postman/ConverterSetupFailed`
 * and `Postman/ConversionFailed`, exit `1`; `Postman/ConverterMissing`, exit `2`) that reaches `ExitCodeService`,
 * which prints it and maps its exit code; a fault in stainlex itself exits `3`.
 */
export class PostmanCommandService {
  private readonly postmanReporterService: PostmanReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps `generate`'s outcome to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {
    this.postmanReporterService = new PostmanReporterService(diagnosticsReporterService);
  }

  /**
   * Adds `postman` and its subcommands to the program.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the subcommands call the Postman module for.
   */
  register(program: Command, commandRun: ICommandRun): void {
    const postman = program
      .command('postman')
      .summary('Generate a Postman collection from your SDK and push it to Postman.')
      .description(
        'Generate a Postman collection from your SDK and push it to Postman. Run `stainlex postman setup` once first: it installs the pinned converter the collection is built with.',
      );
    postman
      .command('setup')
      .summary(
        'Install the pinned Postman converter into the stainlex cache, so postman generate works offline.',
      )
      .description(
        'Install the pinned Postman converter, `openapi-to-postmanv2` 6.4.6, into the stainlex cache. Do this once. Generating a collection then works offline.',
      )
      .action(async (_options, command: Command) => {
        const { format } = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.postman.setUpConverter({
          onFetch: (url) => this.reportSetupFetch(url, format),
        });
        this.reportSetup(outcome, format);
      });
    this.addGenerateCommand(postman, commandRun);
    new PostmanPushCommandService(this.diagnosticsReporterService).register(postman, commandRun);
  }

  /**
   * Adds `generate [--out <dir>] [--dry-run]`: writes the collection and its environment files from the SDK model and
   * the spec, offline.
   *
   * @param postman - the `postman` command.
   * @param commandRun - the run the command calls the Postman module for and records its exit code on.
   */
  private addGenerateCommand(postman: Command, commandRun: ICommandRun): void {
    postman
      .command('generate')
      .summary(
        'Write the Postman collection and its environment files from your SDK and spec, offline.',
      )
      .description(
        "Write a Postman collection shaped like your SDK: one folder per resource, each request named by its method path, such as `cards.transactions.list`. Beside it, write one environment file per SDK environment. Use it to give your API's users a collection that matches the SDK. Run `stainlex postman setup` once first.",
      )
      .option(
        '--out <dir>',
        'the directory the collection and environments are written to',
        postmanDefaultOutputDirectory,
      )
      .option('--dry-run', 'list the files that would be written and write none', false)
      .action(async (options: IPostmanGenerateCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.postman.generate({
          buildSource: MonitorCommandService.toBuildSource(globals, commandRun.startDirectory),
          outputDirectory: options.out,
          isDryRun: options.dryRun,
        });
        commandRun.exitCode = this.exitCodeService.resolvePostmanGenerateExitCode(outcome);
        this.postmanReporterService.reportGenerate(
          outcome,
          globals.format,
          options.dryRun,
          globals,
        );
      });
  }

  /**
   * Prints the registry `postman setup` is about to fetch from, before `npm ci` starts (P8). The setup service has
   * already stripped its credentials.
   *
   * @param url - the registry.
   * @param format - `--format`: stdout under `pretty`; stderr under `json`, so stdout stays one JSON document.
   */
  private reportSetupFetch(url: string, format: OutputFormat): void {
    const line = `fetching from ${url}\n`;
    if (format === OutputFormat.json) {
      this.diagnosticsReporterService.writeErr(line);
      return;
    }
    this.diagnosticsReporterService.writeOut(line);
  }

  /**
   * Prints where the converter is, or that it already was set up.
   *
   * @param outcome - the setup's outcome.
   * @param format - `--format`: one line under `pretty`, the outcome as one JSON document under `json`.
   */
  private reportSetup(outcome: IPostmanConverterSetupOutcome, format: OutputFormat): void {
    if (format === OutputFormat.json) {
      this.diagnosticsReporterService.writeOut(`${JSON.stringify(outcome, null, 2)}\n`);
      return;
    }
    const line = outcome.isAlreadySetUp
      ? `already set up at ${outcome.converterDirectory}`
      : `Postman converter: ${outcome.converterDirectory}`;
    this.diagnosticsReporterService.writeOut(`${line}\n`);
  }
}
