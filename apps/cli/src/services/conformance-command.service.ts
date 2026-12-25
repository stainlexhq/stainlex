import { resolve } from 'node:path';

import { type Command, Option } from 'commander';

import {
  conformanceOfflineOptionDescription,
  offlineOptionFlags,
} from '../constants/offline-option.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IConformanceCommandOptions } from '../interfaces/i-conformance-command-options.js';
import { ConformanceReporterService } from './conformance-reporter.service.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';

/**
 * Adds `stainlex conformance` to the program (F42, MB-14), calling the conformance runner and
 * recording its exit code on the run.
 */
export class ConformanceCommandService {
  private readonly conformanceReporterService: ConformanceReporterService;

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps the report to an exit code.
   */
  constructor(
    diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {
    this.conformanceReporterService = new ConformanceReporterService(diagnosticsReporterService);
  }

  /**
   * Adds `conformance --target <t> [--scenario <pattern>]... [--build-variant <name>] [--offline]` (F42,
   * MB-14, M5 task 463, M18 task 1355): runs the scenarios that match, or every scenario with the row audit when no
   * `--scenario` is given, under every build variant of the driver or the one named, prints the
   * report and records its exit code.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the command calls the runner for and records its exit code on.
   */
  register(program: Command, commandRun: ICommandRun): void {
    program
      .command('conformance')
      .summary('Run the conformance scenarios against a target.')
      .description(
        'Runs the conformance scenarios against the driver of one target. Without a filter it also audits that every contract row is covered. Use it to check that a generated SDK behaves as the contract says.',
      )
      .requiredOption('--target <target>', 'the target whose conformance driver runs (required)')
      .addOption(
        new Option(
          '--scenario <pattern>',
          'run only the scenarios matching <row>/<id> or <id>; * matches any run of characters except /; repeatable',
        )
          .argParser((pattern: string, patterns: string[]) => [...patterns, pattern])
          .default([], 'every scenario, with the row audit'),
      )
      .option(
        '--runtime <executable>',
        "path to the JS runtime executable file that runs the drivers, not a command name (default: stainlex's own Node)",
      )
      .option(
        '--isolated',
        'build the fixtures in a fresh directory removed after the run, so runs in one checkout never share them',
        false,
      )
      .option(
        '--build-variant <name>',
        "run only the driver's build variant <name>, such as v2 for go (default: every build variant)",
      )
      .option(offlineOptionFlags, conformanceOfflineOptionDescription, false)
      .action(async (options: IConformanceCommandOptions, command: Command) => {
        const { format } = command.optsWithGlobals<ICliOptions>();
        const report = await commandRun.stainlexCore.runConformance({
          target: options.target,
          scenarioPatterns: options.scenario.length === 0 ? null : options.scenario,
          runtime:
            options.runtime === undefined
              ? null
              : resolve(commandRun.startDirectory, options.runtime),
          isIsolated: options.isolated,
          buildVariant: options.buildVariant ?? null,
          isOffline: options.offline,
        });
        commandRun.exitCode = this.exitCodeService.resolveConformanceExitCode(report);
        this.conformanceReporterService.reportConformance(report, format, commandRun.exitCode);
      });
  }
}
