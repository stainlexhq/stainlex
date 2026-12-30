import type { IStatusInitOutcome, IStoreKey } from '@stainlex/core';
import type { Command } from 'commander';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusInitCommandOptions } from '../interfaces/i-status-init-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';
import type { TerminalPromptService } from './terminal-prompt.service.js';

/**
 * Adds `stainlex status init` to the `status` group (F50, design part 1 §0.1).
 */
export class StatusInitCommandService {
  /**
   * @param terminalPromptService - asks for the store's key.
   * @param monitorReporterService - prints what was written, as for `monitor init`.
   * @param diagnosticsReporterService - prints what to do next.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly terminalPromptService: TerminalPromptService,
    private readonly monitorReporterService: MonitorReporterService,
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `init --store <store> [--page <host>] [--admin <host>]`: tries the store and the address, writes the files, never
   * over one, and prints the line that starts the page.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the pipeline for and records its exit code on.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('init')
      .summary('Set up a status page in this folder, never over a file.')
      .description(
        "Set up a status page. Run it in an empty folder on the server that will run the admin. It asks for the store's key, tries the store and the page's address, and says what is wrong. Then it writes `status.yml`, `compose.yml`, `.env` and a monitor check for the page, and prints the one line that starts them. To try it on a laptop, run it with `--store ./page` alone. It never overwrites a file.",
      )
      .requiredOption(
        '--store <store>',
        'where the page is published: s3://<bucket>, gs://<bucket>, or a folder in this one such as ./page',
      )
      .option(
        '--page <host>',
        'the host name of the page, such as status.example.com; may be left out with a folder',
      )
      .option(
        '--admin <host>',
        'the host name of the admin, such as status-admin.example.net; may be left out with a folder',
      )
      .action(async (options: IStatusInitCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await (
          await commandRun.stainlexCore.loadStatus()
        ).init({
          page: options.page ?? null,
          admin: options.admin ?? null,
          store: options.store,
          askStoreKey: this.terminalPromptService.isInteractive
            ? (): Promise<IStoreKey> => this.askStoreKey()
            : null,
        });
        commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
        this.monitorReporterService.reportWrite(outcome, globals.format, false, globals);
        if (globals.format !== OutputFormat.json) {
          this.reportNextStep(outcome);
        }
      });
  }

  /** Asks for the three values that a provider shows together when a key is made. */
  private async askStoreKey(): Promise<IStoreKey> {
    const endpoint = await this.terminalPromptService.ask(
      'Endpoint of the store (press Enter for Amazon S3): ',
    );
    const accessKeyId = await this.terminalPromptService.ask(
      'Access key ID (press Enter to use the standard AWS credentials of this server): ',
    );
    const secretAccessKey =
      accessKeyId === ''
        ? ''
        : await this.terminalPromptService.askSecret(
            'Secret access key (it is not shown while you type): ',
          );
    return { endpoint, accessKeyId, secretAccessKey };
  }

  private reportNextStep({ nextCommand, publicUrl }: IStatusInitOutcome): void {
    this.diagnosticsReporterService.writeOut(
      nextCommand === null
        ? '\nNothing was written. Correct this, then run the same command again.\n'
        : `\nNow start it. Put your own email address in place of <your address>:\n\n  ${nextCommand}\n\nIt prints a link. Open it, name your page and its components, and press Publish. The page is then at ${publicUrl}\n`,
    );
  }
}
