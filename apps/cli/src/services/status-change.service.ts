import type { Command } from 'commander';

import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { StatusChangePlanner } from '../interfaces/i-status-change-plan.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { runStatusAction } from './run-status-action.function.js';
import type { StatusAdminChangeService } from './status-admin-change.service.js';
import type { StatusAdminService } from './status-admin.service.js';
import type { StatusEmergencyService } from './status-emergency.service.js';

/**
 * Makes the changes of the everyday commands: through the admin, or with `--without-admin` straight in the store of the page
 * (F50, design appendix §C). The commands are the same for both.
 */
export class StatusChangeService {
  /**
   * @param reporter - prints a refusal as JSON.
   * @param adminService - adds the flag that names the admin.
   * @param adminChangeService - makes a change through the admin.
   * @param emergencyService - makes one without it.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly adminService: Pick<StatusAdminService, 'addAdminOption'>,
    private readonly adminChangeService: Pick<StatusAdminChangeService, 'change'>,
    private readonly emergencyService: Pick<StatusEmergencyService, 'addWriteOptions' | 'change'>,
  ) {}

  /**
   * Adds the flags every command that changes the page has.
   *
   * @param command - the command.
   * @returns the same command.
   */
  addWriteOptions(command: Command): Command {
    return this.emergencyService.addWriteOptions(this.adminService.addAdminOption(command));
  }

  /**
   * Makes a change.
   *
   * @param command - the command that was run, with its flags.
   * @param commandRun - the run, whose exit code it sets.
   * @param plan - works out the change from the page.
   */
  async change(
    command: Command,
    commandRun: ICommandRun,
    plan: StatusChangePlanner,
  ): Promise<void> {
    const { withoutAdmin } = command.opts<IStatusWriteCommandOptions>();
    const service = withoutAdmin === true ? this.emergencyService : this.adminChangeService;
    await runStatusAction(command, commandRun, this.reporter, () =>
      service.change(command, commandRun, plan),
    );
  }
}
