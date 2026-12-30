import { StatusAdminUnreachableException } from '@stainlex/core';
import { thisMachineHosts } from '@stainlex/status';
import { type Command, Option } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { StatusAdminSilentException } from '../exceptions/status-admin-silent.exception.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { ILoadedStatusFile } from '../interfaces/i-loaded-status-file.js';
import type { IStatusAdminSession } from '../interfaces/i-status-admin-session.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { describeWithoutAdmin } from './describe-without-admin.function.js';
import { loadStatusFile } from './load-status-file.function.js';

/** Opens the admin for the commands that work through it (F50, design appendix §C). */
export class StatusAdminService {
  /** @param reporter - prints the warning about an address that is not safe. */
  constructor(private readonly reporter: Pick<DiagnosticsReporterService, 'writeErr'>) {}

  /**
   * Adds the flag that names the admin.
   *
   * @param command - the command.
   * @returns the same command.
   */
  addAdminOption(command: Command): Command {
    return command.addOption(
      new Option(
        '--admin <url>',
        'the admin, in place of adminUrl of status.yml; the API key is in STAINLEX_STATUS_TOKEN',
      ).conflicts('withoutAdmin'),
    );
  }

  /**
   * Does some work through the admin.
   *
   * @param command - the command that was run, with its flags.
   * @param commandRun - the run.
   * @param work - the work.
   * @returns what the work gives.
   * @throws {StatusAdminSilentException} when the admin does not answer, with the command to run in its place.
   */
  async use<T>(
    command: Command,
    commandRun: ICommandRun,
    work: (session: IStatusAdminSession) => Promise<T>,
  ): Promise<T> {
    const { admin, config } = command.optsWithGlobals<IStatusWriteCommandOptions & ICliOptions>();
    const client = await (
      await commandRun.stainlexCore.loadStatus()
    ).openAdminClient({
      adminAddress: admin ?? (await this.readAdminUrl(config, commandRun)),
      commandArguments: commandRun.commandArguments,
      signal: commandRun.interruptSignal,
    });
    if (isReadableOnTheWay(client.adminAddress)) {
      this.reporter.writeErr(`${statusAdminWords.plainAddress(client.adminAddress)}
`);
    }
    const configArguments = config === undefined ? [] : ['--config', config];
    const adminArguments = admin === undefined ? configArguments : ['--admin', admin];
    try {
      return await work({ client, adminArguments });
    } catch (error) {
      if (!(error instanceof StatusAdminUnreachableException)) throw error;
      const { advice, commandLines } = await describeWithoutAdmin(command, commandRun);
      throw new StatusAdminSilentException(error, advice, commandLines);
    }
  }

  /** Reads `adminUrl` of `status.yml`, and minds no other fault of that file. */
  private async readAdminUrl(
    configPath: string | undefined,
    commandRun: ICommandRun,
  ): Promise<string> {
    const { adminMissing } = statusAdminWords.refusals;
    let file: ILoadedStatusFile;
    try {
      file = await loadStatusFile(configPath, commandRun);
    } catch (error) {
      if (!(error instanceof StatusFileUnusableException)) throw error;
      throw new StatusCommandRefusedException(`${error.message} ${adminMissing}`);
    }
    const { config, path } = file;
    if (config.adminUrl !== undefined) return config.adminUrl;
    throw new StatusFileUnusableException(
      path,
      `It has no adminUrl that is right. ${adminMissing}`,
    );
  }
}

/** @returns whether what goes to an address can be read by others: it is `http`, and leaves this computer. */
function isReadableOnTheWay(address: string): boolean {
  const { hostname, protocol } = new URL(address);
  const isThisMachine = thisMachineHosts.has(hostname) || /^127(?:\.\d+){3}$/.test(hostname);
  return protocol === 'http:' && !isThisMachine;
}
