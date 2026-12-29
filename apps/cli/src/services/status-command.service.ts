import type { Command } from 'commander';

import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { ExitCodeService } from './exit-code.service.js';
import { MonitorReporterService } from './monitor-reporter.service.js';
import { StatusAdminChangeService } from './status-admin-change.service.js';
import { StatusAdminService } from './status-admin.service.js';
import { StatusBackupCommandService } from './status-backup-command.service.js';
import { StatusChangeService } from './status-change.service.js';
import { StatusComponentCommandService } from './status-component-command.service.js';
import { StatusDowntimeCommandService } from './status-downtime-command.service.js';
import { StatusDoctorCommandService } from './status-doctor-command.service.js';
import { StatusDraftCommandService } from './status-draft-command.service.js';
import { StatusEmergencyService } from './status-emergency.service.js';
import { StatusExportCommandService } from './status-export-command.service.js';
import { StatusIncidentCommandService } from './status-incident-command.service.js';
import { StatusIncidentReadCommandService } from './status-incident-read-command.service.js';
import { StatusInitCommandService } from './status-init-command.service.js';
import { StatusPreviewCommandService } from './status-preview-command.service.js';
import { StatusPublishCommandService } from './status-publish-command.service.js';
import { StatusRestoreCommandService } from './status-restore-command.service.js';
import { StatusSchemaCommandService } from './status-schema-command.service.js';
import { StatusServeCommandService } from './status-serve-command.service.js';
import { StatusSignInLinkCommandService } from './status-sign-in-link-command.service.js';
import { TerminalPromptService } from './terminal-prompt.service.js';

/**
 * Adds the `stainlex status` command group to the program (F50, design appendix §C); each subcommand is its own
 * service, so no two of them share a file.
 */
export class StatusCommandService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   * @param exitCodeService - maps each command's outcome to an exit code.
   */
  constructor(
    private readonly diagnosticsReporterService: DiagnosticsReporterService,
    private readonly exitCodeService: ExitCodeService,
  ) {}

  /**
   * Adds `status` and its subcommands to the program.
   *
   * @param program - the program with its global flags.
   * @param commandRun - the run the commands call the pipeline for and record their exit code on.
   */
  register(program: Command, commandRun: ICommandRun): void {
    const status = program
      .command('status')
      .summary('Run a status page on your own host.')
      .description(
        'Run a status page on your own host. The page is plain files in a store that readers open directly, so it stays up when your product is down.',
      );
    new StatusInitCommandService(
      new TerminalPromptService(process.stdin, this.diagnosticsReporterService),
      new MonitorReporterService(this.diagnosticsReporterService),
      this.diagnosticsReporterService,
      this.exitCodeService,
    ).register(status, commandRun);
    new StatusSchemaCommandService(this.diagnosticsReporterService).register(status);
    new StatusServeCommandService(this.diagnosticsReporterService).register(status, commandRun);
    new StatusDoctorCommandService(this.diagnosticsReporterService, this.exitCodeService).register(
      status,
      commandRun,
    );
    const emergencyService = new StatusEmergencyService(this.diagnosticsReporterService);
    this.registerEverydayCommands(status, commandRun, emergencyService);
    new StatusPublishCommandService(
      this.diagnosticsReporterService,
      this.exitCodeService,
      emergencyService,
    ).register(status, commandRun);
    new StatusPreviewCommandService(
      this.diagnosticsReporterService,
      this.exitCodeService,
      new StatusAdminService(this.diagnosticsReporterService),
    ).register(status, commandRun);
    new StatusBackupCommandService(this.diagnosticsReporterService).register(status, commandRun);
    new StatusRestoreCommandService(this.diagnosticsReporterService).register(status, commandRun);
    new StatusExportCommandService(this.diagnosticsReporterService).register(status, commandRun);
    new StatusSignInLinkCommandService(this.diagnosticsReporterService).register(
      status,
      commandRun,
    );
  }

  /** Adds the commands that work through the admin, and those of them that also work without it. */
  private registerEverydayCommands(
    status: Command,
    commandRun: ICommandRun,
    emergencyService: StatusEmergencyService,
  ): void {
    const reporter = this.diagnosticsReporterService;
    const adminService = new StatusAdminService(reporter);
    const adminChanges = new StatusAdminChangeService(reporter, adminService);
    const changes = new StatusChangeService(reporter, adminService, adminChanges, emergencyService);
    const reads = new StatusIncidentReadCommandService(reporter, adminService);
    new StatusIncidentCommandService(changes, reads).register(status, commandRun);
    new StatusDraftCommandService(reporter, adminService).register(status, commandRun);
    new StatusDowntimeCommandService(changes).register(status, commandRun);
    new StatusComponentCommandService(reporter, changes, adminService, emergencyService).register(
      status,
      commandRun,
    );
  }
}
