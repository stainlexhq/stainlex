import { cliResultSchemaVersion } from '@stainlex/core';
import { EmergencyAction, type ISiteModel, pageWords } from '@stainlex/status';
import type { Command } from 'commander';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusComponentListJsonReport } from '../interfaces/i-status-component-list-json-report.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { findStatusComponent, readComponentStatus } from './find-status-component.function.js';
import type { StatusEmergencyService } from './status-emergency.service.js';

/** Adds `stainlex status component` to the `status` group (F50, design appendix §C): list components, and set one's status. */
export class StatusComponentCommandService {
  /**
   * @param reporter - prints the list.
   * @param emergencyService - opens the store, writes the change and reports it.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly emergencyService: StatusEmergencyService,
  ) {}

  /**
   * Adds `component` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the status page for, and whose exit code they set.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const component = status
      .command('component')
      .summary('List the components of the page, and set the status of one.')
      .description(
        'List the components of your status page with what they show, and set the status of one. For now this works only with `--without-admin`: straight to the store of the page, also while your admin is down.',
      );
    this.registerList(component, commandRun);
    this.registerSet(component, commandRun);
  }

  private registerList(component: Command, commandRun: ICommandRun): void {
    const command = component
      .command('list')
      .summary('List the components with what they show.')
      .description(
        'List the components of your status page with what they show now. The names are what the other commands take.',
      );
    this.emergencyService.addStoreOptions(command).action(async () => {
      const options = command.optsWithGlobals<IStatusWriteCommandOptions & ICliOptions>();
      const store = await this.emergencyService.openStore(options, commandRun);
      store.diagnostics.forEach((diagnostic) =>
        this.reporter.writeErr(`${this.reporter.renderDiagnostic(diagnostic, options.debug)}\n`),
      );
      const page = await this.emergencyService.readPage(store);
      this.reportList(page, store.storeAddress, options.format);
    });
  }

  private registerSet(component: Command, commandRun: ICommandRun): void {
    const command = component
      .command('set')
      .summary('Set the status of a component, without an incident.')
      .description(
        'Set the status of a component on your status page without an incident. Readers get no text with it, so use `status incident open` to tell them what is wrong.',
      )
      .argument(
        '<name>',
        'its name in any case, such as payments-api for "Payments API", or its id',
      )
      .argument(
        '<status>',
        'operational, under_maintenance, degraded_performance, partial_outage or major_outage; the beginning is enough',
      );
    this.emergencyService
      .addWriteOptions(command)
      .action(async (name: string, typedStatus: string) => {
        await this.emergencyService.change(command, commandRun, ({ components }) => ({
          change: {
            action: EmergencyAction.setComponent,
            fields: {
              componentId: findStatusComponent(name, components).id,
              status: readComponentStatus(typedStatus),
            },
          },
          incidentId: null,
          readBack: [],
        }));
      });
  }

  /** Prints the components: under `json` as {@link IStatusComponentListJsonReport}. */
  private reportList(
    { components, overallStatus }: ISiteModel,
    storeAddress: string,
    format: OutputFormat,
  ): void {
    if (format === OutputFormat.json) {
      const report: IStatusComponentListJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        ...{ storeAddress, overallStatus, components },
      };
      this.reporter.writeOut(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const lines = components.map(
      ({ name, shownStatus }) => `${name}: ${pageWords.statuses[shownStatus].label}`,
    );
    this.reporter.writeOut(`${[...lines, statusCommandWords.overall(overallStatus)].join('\n')}\n`);
  }
}
