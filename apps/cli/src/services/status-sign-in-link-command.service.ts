import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { cliResultSchemaVersion, EnvService, type ISignInLink } from '@stainlex/core';
import { type Command, Option } from 'commander';

import {
  statusDefaultConfigPath,
  statusDefaultStatePath,
} from '../constants/status-command-defaults.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusFileUnusableException } from '../exceptions/status-file-unusable.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusSignInLinkCommandOptions } from '../interfaces/i-status-sign-in-link-command-options.js';
import type { IStatusSignInLinkJsonReport } from '../interfaces/i-status-sign-in-link-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Adds `stainlex status sign-in-link` to the `status` group (F50, design part 2 §9.5): the first owner's way in, and
 * everybody's when the identity provider is down.
 *
 * @remarks
 * It works on the database file. From `status.yml` it takes `adminUrl`, which the link begins with, and it minds no other
 * fault of that file. It calls nothing over the network.
 */
export class StatusSignInLinkCommandService {
  private readonly envService = new EnvService();

  /**
   * @param diagnosticsReporterService - prints the link.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Adds `sign-in-link` with its flags.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the command calls the status page for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    status
      .command('sign-in-link')
      .summary('Print a link that signs one person in to the admin.')
      .description(
        'Print a link that signs one person in to the admin of your status page. It works once, for 15 minutes. Run it on the host for the first owner, and whenever your identity provider or your mail is down.',
      )
      .requiredOption('--email <address>', 'the email address of the person')
      .addOption(
        new Option(
          '--role <role>',
          'what the person may do; the first person is always an owner, and somebody who is known keeps their role without it',
        ).choices(['owner', 'editor', 'reader']),
      )
      .option('--state <file>', 'the database of the status page', statusDefaultStatePath)
      .action(async (options: IStatusSignInLinkCommandOptions, command: Command) => {
        const { config, format } = command.optsWithGlobals<ICliOptions>();
        const adminUrl = await this.readAdminUrl(config ?? statusDefaultConfigPath, commandRun);
        this.reportLink(await this.createLink(options, adminUrl, commandRun), format);
      });
  }

  /**
   * Reads where the admin is.
   *
   * @param configPath - `status.yml`, as typed.
   * @param commandRun - the run, whose directory a relative path is resolved against.
   * @returns `adminUrl`.
   * @throws {StatusFileUnusableException} when the file cannot be read, or has no `adminUrl` that is right.
   */
  private async readAdminUrl(configPath: string, commandRun: ICommandRun): Promise<string> {
    const path = resolve(commandRun.startDirectory, configPath);
    const bytes = await readFile(path).catch(() => null);
    if (bytes === null) {
      throw new StatusFileUnusableException(
        path,
        'There is no file that can be read there. Name your status.yml with --config.',
      );
    }
    const { config, diagnostics } = commandRun.stainlexCore.status.statusConfigService.load({
      path,
      bytes,
      directory: dirname(path),
      environment: this.envService.resolveProcessEnvironment(),
    });
    if (config.adminUrl === undefined) {
      throw new StatusFileUnusableException(
        path,
        `The link begins with its adminUrl. ${diagnostics.map(({ message }) => message).join(' ')}`,
      );
    }
    return config.adminUrl;
  }

  /** Opens the database for as long as it takes to write the link. */
  private async createLink(
    { email, role, state }: IStatusSignInLinkCommandOptions,
    adminUrl: string,
    { startDirectory, stainlexCore: { status } }: ICommandRun,
  ): Promise<ISignInLink> {
    const database = await status.openDatabase(resolve(startDirectory, state));
    try {
      const serverModule = await status.loadServerModule();
      const store = status.statusModule.createStore(database);
      return await serverModule
        .createSignInLinkService(store)
        .createLink({ email, role, adminUrl });
    } finally {
      database.close();
    }
  }

  /** Prints the link: under `json` as {@link IStatusSignInLinkJsonReport}, else on a line of its own to copy. */
  private reportLink({ address, role, expiresAt }: ISignInLink, format: OutputFormat): void {
    const report: IStatusSignInLinkJsonReport = {
      schemaVersion: cliResultSchemaVersion,
      address,
      role,
      expiresAt: expiresAt.toISOString(),
    };
    this.diagnosticsReporterService.writeOut(
      format === OutputFormat.json
        ? `${JSON.stringify(report, null, 2)}\n`
        : `Open this address in a browser to sign in. Role: ${role}. It works once, for 15 minutes.\n${address}\n`,
    );
  }
}
