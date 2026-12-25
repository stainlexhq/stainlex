import { EnvService, ToolchainService } from '@stainlex/core';
import { MonitorBundleTarget } from '@stainlex/monitor';
import { monitorRuntimeDirectory } from '@stainlex/monitor-runners';
import { type Command, Option } from 'commander';

import {
  monitorDefaultBundleDirectoryPrefix,
  monitorDefaultCheckDirectory,
} from '../constants/monitor-command-defaults.constant.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorBundleCommandOptions } from '../interfaces/i-monitor-bundle-command-options.js';
import type { IMonitorCommandInputs } from '../interfaces/i-monitor-command-inputs.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/**
 * Adds `stainlex monitor bundle` to the `monitor` group (F48, M16 design §6).
 *
 * @remarks
 * The monitor package imports neither core nor the runners, so this command resolves what lives there: the prebuilt
 * runtimes of `@stainlex/monitor-runners`, core's toolchain (which finds the seeded Deno, as `monitor run` does) and
 * the seeded `DENO_DIR` that `STAINLEX_DENO_DIR` names. The layer's Deno is the Linux x64 one (`stainlex monitor setup
 * --platform linux-x64`), not this machine's.
 */
export class MonitorBundleCommandService {
  private readonly envService = new EnvService();

  /**
   * @param monitorReporterService - prints what was written and the bundle's summary.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `bundle --target <target> [--dir <dir>] [--out <dir>]`: writes a deployable bundle of the checks for AWS
   * Lambda or Cloudflare Workers into an absent or empty directory.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on.
   * @param inputs - fills the build source, for a check that needs the SDK model.
   */
  register(monitor: Command, commandRun: ICommandRun, inputs: IMonitorCommandInputs): void {
    monitor
      .command('bundle')
      .summary(
        'Write a deployable bundle of the checks for a serverless runner, never over a file.',
      )
      .description(
        'Write a deployable bundle of your checks for a serverless runner, AWS Lambda or Cloudflare Workers. Use it before you deploy to either. It writes into an absent or empty directory and never over a file. Cloud Run needs no bundle: its image holds the CLI.',
      )
      .addOption(
        new Option('--target <target>', 'the serverless runner to bundle for (required)')
          .choices(Object.values(MonitorBundleTarget))
          .makeOptionMandatory(),
      )
      .option('--dir <dir>', 'the directory of the check files', monitorDefaultCheckDirectory)
      .option(
        '--out <dir>',
        `the absent or empty directory to write the bundle to (default: ${monitorDefaultBundleDirectoryPrefix}<target>)`,
      )
      .action(async (options: IMonitorBundleCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const outcome = await commandRun.stainlexCore.monitor.bundle({
          target: options.target,
          checkDirectory: options.dir,
          outputDirectory: options.out ?? `${monitorDefaultBundleDirectoryPrefix}${options.target}`,
          buildSource: inputs.toBuildSource(globals),
          runtimeDirectory: monitorRuntimeDirectory,
          toolchain: new ToolchainService(this.envService).createLambdaLayerToolchain(),
          denoDirectory: this.envService.resolveDenoDirectory(),
        });
        commandRun.exitCode = this.exitCodeService.resolveMonitorWriteExitCode(outcome);
        this.monitorReporterService.reportBundle(outcome, globals.format, globals);
      });
  }
}
