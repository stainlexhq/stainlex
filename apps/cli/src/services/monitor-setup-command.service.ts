import {
  denoLambdaPlatform,
  denoPins,
  type IDenoSetupListener,
  type IDenoSetupOutcome,
  type IDenoSetupRequest,
} from '@stainlex/monitor';
import { type Command, Option } from 'commander';

import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IMonitorSetupCommandOptions } from '../interfaces/i-monitor-setup-command-options.js';
import type { ExitCodeService } from './exit-code.service.js';
import type { MonitorReporterService } from './monitor-reporter.service.js';

/** The pinned `<platform>-<arch>` pairs `--platform` takes, from the one pin table. */
const pinnedPlatforms = denoPins.platforms.map(({ platform, arch }) => `${platform}-${arch}`);

/**
 * Adds `stainlex monitor setup` to the `monitor` group (R2): downloads the pinned Deno and caches the script
 * libraries, the only stainlex command that uses the network on purpose (P8).
 *
 * @remarks
 * Where it downloads from and writes to (the cache directory, `STAINLEX_DENO_DIR`, `STAINLEX_DENO_RELEASE_URL` and
 * `NPM_CONFIG_REGISTRY`) is core's to resolve; the request carries only the platform. A refusal comes back as a
 * diagnostic and exits `1`; a fault in stainlex itself throws and exits `3`.
 *
 * `--platform` fetches the Deno for another machine, such as the Linux x64 one the `aws-lambda` layer runs
 * (R-21). That binary cannot run here, so it is only downloaded and checked, with no `deno cache`; this machine's own
 * Deno and `DENO_DIR` are then set up too (a no-op when they already are), because the layer ships that `DENO_DIR`.
 * The foreign one goes first, so an unpinned platform or a bad download refuses before the host's is fetched.
 */
export class MonitorSetupCommandService {
  /**
   * @param monitorReporterService - prints each URL before it is fetched, then what was set up.
   * @param exitCodeService - maps the outcome to an exit code.
   */
  constructor(
    private readonly monitorReporterService: MonitorReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `setup [--platform <os-arch>]`: sets up Deno for this machine, or for a pinned platform, printing
   * `fetching <url>` before each download.
   *
   * @param monitor - the `monitor` command.
   * @param commandRun - the run the command calls the monitor for and records its exit code on; its interrupt signal
   *   stops the download.
   */
  register(monitor: Command, commandRun: ICommandRun): void {
    monitor
      .command('setup')
      .summary(
        'Download the pinned Deno and cache the script libraries, so monitor run works offline.',
      )
      .description(
        'Download the pinned Deno, check it against its SHA-256, and cache the script libraries. Do this once so that `stainlex monitor run` can run checks that have scripts, offline. Checks without scripts never need it.',
      )
      .addOption(
        new Option(
          '--platform <os-arch>',
          `fetch the Deno binary for another platform (${pinnedPlatforms.join(', ')}); the aws-lambda layer needs ${denoLambdaPlatform}`,
        ).default(null),
      )
      .action(async (options: IMonitorSetupCommandOptions, command: Command) => {
        const globals = command.optsWithGlobals<ICliOptions>();
        const listener: IDenoSetupListener = {
          onFetch: (url) => this.monitorReporterService.reportSetupFetch(url, globals.format),
        };
        const outcome = await this.setUp(options.platform, commandRun, listener);
        commandRun.exitCode = this.exitCodeService.resolveMonitorSetupExitCode(outcome);
        this.monitorReporterService.reportSetup(outcome, globals.format, globals);
      });
  }

  /**
   * Sets Deno up for this machine, or, for another platform, its binary first and then this machine's.
   *
   * @param platform - `--platform`, or `null` for this machine.
   * @param commandRun - calls the monitor and carries the interrupt signal.
   * @param listener - hears each URL before it is fetched.
   * @returns this machine's outcome; for another platform, the binary's `denoPath` with this machine's `DENO_DIR`
   *   and every URL fetched, or the first refusal alone.
   */
  private async setUp(
    platform: string | null,
    commandRun: ICommandRun,
    listener: IDenoSetupListener,
  ): Promise<IDenoSetupOutcome> {
    const setUpDeno = (request: IDenoSetupRequest): Promise<IDenoSetupOutcome> =>
      commandRun.stainlexCore.monitor.setUpDeno(request, listener, commandRun.interruptSignal);
    const host: IDenoSetupRequest = {
      platform: process.platform,
      arch: process.arch,
      isBinaryOnly: false,
    };
    const hostName = `${host.platform}-${host.arch}`;
    if (platform === null || platform === hostName) {
      return setUpDeno(host);
    }
    const separator = platform.indexOf('-');
    const binary = await setUpDeno({
      platform: separator < 0 ? platform : platform.slice(0, separator),
      arch: separator < 0 ? '' : platform.slice(separator + 1),
      isBinaryOnly: true,
    });
    if (binary.diagnostics.length > 0) {
      return binary;
    }
    const hostOutcome = await setUpDeno(host);
    return {
      fetchedUrls: [...binary.fetchedUrls, ...hostOutcome.fetchedUrls],
      denoPath: binary.denoPath,
      denoDirectory: hostOutcome.denoDirectory,
      isAlreadySetUp: binary.isAlreadySetUp && hostOutcome.isAlreadySetUp,
      diagnostics: hostOutcome.diagnostics,
    };
  }
}
