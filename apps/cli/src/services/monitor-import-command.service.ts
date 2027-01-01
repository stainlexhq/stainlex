import { DomainException } from '@stainlex/diagnostics';
import { runscopeApiBaseUrl } from '@stainlex/monitor';
import type { Command } from 'commander';

import {
  monitorDefaultImportDirectory,
  monitorDefaultTokenVariable,
} from '../constants/monitor-command-defaults.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { IMonitorImportCommandOptions } from '../interfaces/i-monitor-import-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor import runscope` to the `monitor` group (F48, design §3.4, §9).
 */
export class MonitorImportCommandService {
  /**
   * @param monitorReporterService - prints what was written, and the report under `--dry-run`.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `import runscope [files...]`: converts Runscope exports, or a pulled bucket, to check files, never over a
   * file. With neither a file nor `--bucket` it is a usage error (exit `2`), raised before anything is written. An
   * import that stops on a `Monitor/*` exception (no token, a failed request, a file that is no export) is printed as
   * that diagnostic, with its code, and keeps the exception's own exit code.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   * @param inputs - reads the environment that holds the token.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('import')
      .summary('Convert Runscope tests to check files, never over a file.')
      .description(
        'Convert Runscope tests to check files. It is a group with one subcommand, `monitor import runscope`. It never overwrites a file.',
      )
      .command('runscope')
      .summary('Convert Runscope export files, or a bucket pulled through its API.')
      .description(
        'Convert Runscope (sold today as BlazeMeter API Monitoring) export files, or a bucket pulled read-only through the Runscope API, into check files and an import report. Use it once, when you move your API checks from Runscope. It never overwrites a file. Secrets move to `{{env.NAME}}` references.',
      )
      .argument('[files...]', 'Runscope export files to read')
      .option(
        '--bucket <key>',
        'the key of the Runscope bucket to pull through the API, using the token from --token-env',
      )
      .option(
        '--token-env <NAME>',
        'the variable that holds the Runscope token',
        monitorDefaultTokenVariable,
      )
      .option('--api-url <url>', "the Runscope API's base URL", runscopeApiBaseUrl)
      .option(
        '--out <dir>',
        'the directory the check files and the report go under',
        monitorDefaultImportDirectory,
      )
      .option('--dry-run', 'list the files that would be written and write none', false)
      .action(async (files: string[], options: IMonitorImportCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        if (files.length === 0 && options.bucket === undefined) {
          command.error(
            'error: Name the Runscope export files to read, or a bucket to pull with --bucket <key>.',
            { exitCode: ExitCode.usage, code: 'stainlex.importInput' },
          );
        }
        try {
          const outcome = await commandRun.stainlexCore.monitor.importRunscope({
            filePaths: files,
            bucketKey: options.bucket ?? null,
            tokenVariable: options.tokenEnv,
            apiBaseUrl: options.apiUrl,
            outputDirectory: options.out,
            isDryRun: options.dryRun,
            environment: inputs.resolveEnvironment(),
          });
          commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
          this.monitorReporterService.reportWrite(outcome, globals.format, options.dryRun, globals);
        } catch (error) {
          if (!(error instanceof DomainException) || !error.code.startsWith('Monitor/')) {
            throw error;
          }
          commandRun.exitCode = this.exitCodeService.resolveErrorExitCode(error);
          this.monitorReporterService.reportImportRefusal(error, globals.format, globals);
        }
      });
  }
}
