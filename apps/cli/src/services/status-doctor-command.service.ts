import { resolve } from 'node:path';

import { cliResultSchemaVersion, type IDoctorReport, type IDoctorResult } from '@stainlex/core';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { type Command, Option } from 'commander';

import {
  statusDefaultAdminPort,
  statusDefaultStatePath,
} from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusDoctorCommandOptions } from '../interfaces/i-status-doctor-command-options.js';
import type { IStatusDoctorJsonReport } from '../interfaces/i-status-doctor-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { loadStatusFile } from './load-status-file.function.js';
import { parsePort } from './parse-port.function.js';

/** The severities that the last line counts, the worst first, with the word for one. */
const countedSeverities = [
  [DiagnosticSeverity.error, 'error'],
  [DiagnosticSeverity.warning, 'warning'],
  [DiagnosticSeverity.note, 'note'],
] as const;

/**
 * Adds `stainlex status doctor` to the `status` group (F50, design part 3 §16.1): everything that can be wrong with a status
 * page, on one screen, with one next step for each.
 *
 * @remarks
 * The faults of `status.yml` are findings like any other, so only a file that cannot be read stops it.
 */
export class StatusDoctorCommandService {
  /**
   * @param diagnosticsReporterService - prints what was found.
   * @param exitCodeService - maps the report to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `doctor` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for, and whose exit code it sets.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('doctor')
      .summary('Say what is wrong with your page, and what to do.')
      .description(
        'Check everything your status page needs: the settings, the database, the admin, the stores, the public address, the monitor and the providers. Of each it says what is wrong and what to do next. Run it on the server, also when the admin is down.',
      )
      .addOption(
        new Option('--admin-port <n>', 'the port that status serve listens on')
          .default(statusDefaultAdminPort)
          .argParser(parsePort),
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async ({ adminPort, state }: IStatusDoctorCommandOptions, command: Command) => {
        const { config: configPath, format } = command.optsWithGlobals<ICliOptions>();
        const { config, diagnostics, directory, offParts } = await loadStatusFile(
          configPath,
          commandRun,
        );
        const report = await (
          await commandRun.stainlexCore.loadStatus()
        ).doctor({
          ...{ config, offParts, configDiagnostics: diagnostics, configDirectory: directory },
          adminPort,
          databasePath: resolve(commandRun.startDirectory, state),
        });
        commandRun.exitCode = this.exitCodeService.resolveStatusDoctorExitCode(report);
        this.report(report, format);
      });
  }

  /** Prints the report: under `json` as {@link IStatusDoctorJsonReport}. */
  private report(report: IDoctorReport, format: OutputFormat): void {
    const json: IStatusDoctorJsonReport = { schemaVersion: cliResultSchemaVersion, ...report };
    this.diagnosticsReporterService.writeOut(
      format === OutputFormat.json
        ? `${JSON.stringify(json, null, 2)}\n`
        : `${report.checks.map(renderResult).join('')}\n${renderCount(report)}\n`,
    );
  }
}

/** @returns one line for a check without findings, else the problem and the next step of each finding. */
function renderResult({ name, findings }: IDoctorResult): string {
  if (findings.length === 0) {
    return `ok       ${name}\n`;
  }
  return findings
    .map(({ code, nextStep, problem, severity }) => {
      const suffix = code === null ? '' : ` (${code})`;
      return `${severity.padEnd(8)} ${name}\n         ${problem}${suffix}\n         Next: ${nextStep}\n`;
    })
    .join('');
}

/** @returns how many findings there are of each severity. */
function renderCount({ checks }: IDoctorReport): string {
  const findings = checks.flatMap((check) => check.findings);
  const counts = countedSeverities
    .map(([severity, word]) => ({
      word,
      count: findings.filter((finding) => finding.severity === severity).length,
    }))
    .filter(({ count }) => count > 0)
    .map(({ count, word }) => `${String(count)} ${word}${count === 1 ? '' : 's'}`);
  return counts.length === 0
    ? `All ${String(checks.length)} checks are fine.`
    : `${String(checks.length)} checks: ${counts.join(', ')}.`;
}
