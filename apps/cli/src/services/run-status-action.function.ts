import { cliResultSchemaVersion } from '@stainlex/core';
import { DomainException } from '@stainlex/diagnostics';
import type { Command } from 'commander';

import { ExitCode } from '../enums/exit-code.enum.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusAdminSilentException } from '../exceptions/status-admin-silent.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusErrorJsonReport } from '../interfaces/i-status-error-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Runs the work of an everyday `status` command. With `--format json` a refusal is a JSON document on stdout, like any other
 * answer, so a script reads one place only (F50, design part 3 §12).
 *
 * @param command - the command that was run, with its flags.
 * @param commandRun - the run, whose exit code a refusal sets.
 * @param reporter - prints the document.
 * @param work - does what the command is for.
 * @throws whatever the work throws without `--format json`, and always an internal fault, which is no answer.
 */
export async function runStatusAction(
  command: Command,
  commandRun: ICommandRun,
  reporter: DiagnosticsReporterService,
  work: () => Promise<void>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    const { format } = command.optsWithGlobals<ICliOptions>();
    if (format !== OutputFormat.json || !(error instanceof DomainException)) throw error;
    const { code, exitCode, message } = error;
    const commandLines = error instanceof StatusAdminSilentException ? error.commandLines : null;
    const report: IStatusErrorJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      error: { code, message, exitCode, commandLines },
    };
    commandRun.exitCode = exitCode === 1 ? ExitCode.failed : ExitCode.usage;
    reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
  }
}
