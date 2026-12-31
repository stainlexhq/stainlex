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
import { StatusHubCommandService } from './status-hub-command.service.js';
import { StatusImportCommandService } from './status-import-command.service.js';
import { StatusIncidentCommandService } from './status-incident-command.service.js';
import { StatusIncidentReadCommandService } from './status-incident-read-command.service.js';
import { StatusInitCommandService } from './status-init-command.service.js';
import { StatusPreviewCommandService } from './status-preview-command.service.js';
import { StatusPublishCommandService } from './status-publish-command.service.js';
import { StatusRestoreCommandService } from './status-restore-command.service.js';
import { StatusSchemaCommandService } from './status-schema-command.service.js';
import { StatusServeCommandService } from './status-serve-command.service.js';
import { StatusSignInLinkCommandService } from './status-sign-in-link-command.service.js';
import { StatusSubscribersCommandService } from './status-subscribers-command.service.js';
import { TerminalPromptService } from './terminal-prompt.service.js';

/**
 * Adds the subcommands of `stainlex status` to its group (F50, design appendix §C); each is its own service, so no two of
 * them share a file.
 *
 * @remarks
 * `CommandRegistrationService` adds the group itself, and imports this file only for a command line that needs the
 * subcommands, since they bring the words and rules of the status page.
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
   * Adds the subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the pipeline for and record their exit code on.
   */
  register(status: Command, commandRun: ICommandRun): void {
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
    new StatusImportCommandService(this.diagnosticsReporterService).register(status, commandRun);
    new StatusSubscribersCommandService(this.diagnosticsReporterService).register(
      status,
      commandRun,
    );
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
    new StatusHubCommandService(reporter, adminService).register(status, commandRun);
  }
}
