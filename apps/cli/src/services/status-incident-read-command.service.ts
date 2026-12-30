import { cliResultSchemaVersion } from '@stainlex/core';
import { EventKind, type ISiteEvent, type ISiteModel, pageWords } from '@stainlex/status';
import type { Command } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type {
  IStatusIncidentJsonReport,
  IStatusIncidentListJsonReport,
} from '../interfaces/i-status-incident-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { findStatusEvent } from './find-status-event.function.js';
import { runStatusAction } from './run-status-action.function.js';
import type { StatusAdminService } from './status-admin.service.js';

/** Adds `list` and `show` to `stainlex status incident` (F50, design appendix §C). Both read, and change nothing. */
export class StatusIncidentReadCommandService {
  /**
   * @param reporter - prints the incidents.
   * @param adminService - opens the admin.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly adminService: StatusAdminService,
  ) {}

  /**
   * Adds the two commands.
   *
   * @param incident - the `status incident` command.
   * @param commandRun - the run the commands call the admin for.
   */
  register(incident: Command, commandRun: ICommandRun): void {
    this.registerList(incident, commandRun);
    this.registerShow(incident, commandRun);
  }

  private registerList(incident: Command, commandRun: ICommandRun): void {
    const command = incident
      .command('list')
      .summary('List the incidents that are open or recent.')
      .description(
        'List the incidents on your status page: those that are open, those of the last 90 days and the newest ones before, with their ids.',
      );
    this.adminService.addAdminOption(command).action(async () => {
      await this.read(command, commandRun, ({ events }, adminAddress) => {
        const incidents = events.filter(({ kind }) => kind === EventKind.incident);
        const report: IStatusIncidentListJsonReport = {
          schemaVersion: cliResultSchemaVersion,
          ...{ adminAddress, incidents },
        };
        const lines = incidents.map((event) => `${event.id}  ${describeEvent(event)}`);
        return [report, lines.length === 0 ? [statusAdminWords.noIncidents] : lines];
      });
    });
  }

  private registerShow(incident: Command, commandRun: ICommandRun): void {
    const command = incident
      .command('show')
      .summary('Show an incident with its updates.')
      .description(
        'Show an incident on your status page with its components and all its updates, the newest first.',
      )
      .argument('[id]', 'its id or the address of its page; not needed while only one is open');
    this.adminService.addAdminOption(command).action(async (id: string | undefined) => {
      await this.read(command, commandRun, ({ events, page }, adminAddress) => {
        const event = findStatusEvent(id, EventKind.incident, events);
        const publicAddress = `${page.url}/incidents/${event.id}`;
        const report: IStatusIncidentJsonReport = {
          schemaVersion: cliResultSchemaVersion,
          ...{ adminAddress, publicAddress, incident: event },
        };
        return [report, [describeEvent(event), ...listDetails(event, publicAddress)]];
      });
    });
  }

  /** Reads the page, and prints what the command makes of it: a JSON document, or lines. */
  private async read(
    command: Command,
    commandRun: ICommandRun,
    describe: (page: ISiteModel, adminAddress: string) => readonly [object, readonly string[]],
  ): Promise<void> {
    const isJson = command.optsWithGlobals<ICliOptions>().format === OutputFormat.json;
    await runStatusAction(command, commandRun, this.reporter, () =>
      this.adminService.use(command, commandRun, async ({ client }) => {
        const { model } = await client.readPage();
        const [report, lines] = describe(model, client.adminAddress);
        this.reporter.writeOut(`${isJson ? JSON.stringify(report, null, 2) : lines.join('\n')}\n`);
      }),
    );
  }
}

/** @returns the name of an incident, where it stands and when it was. */
function describeEvent({ name, resolvedAtMs, startedAtMs, state }: ISiteEvent): string {
  const { since, untilTime } = statusAdminWords;
  const start = toMinute(startedAtMs);
  const times = resolvedAtMs === null ? since(start) : untilTime(start, toMinute(resolvedAtMs));
  return `${name}: ${pageWords.eventStates[state]}, ${times}`;
}

/** @returns the rest of an incident: its address, its components, its impact and its updates. */
function listDetails({ components, impact, updates }: ISiteEvent, publicAddress: string): string[] {
  return [
    statusAdminWords.address(publicAddress),
    ...components.map(({ name, status }) => `${name}: ${pageWords.statuses[status].label}`),
    statusCommandWords.impact(pageWords.impacts[impact]),
    ...updates.flatMap(({ displayAtMs, state, text }) => [
      `${toMinute(displayAtMs)}  ${pageWords.eventStates[state]}`,
      `  ${text.replaceAll('\n', '\n  ')}`,
    ]),
  ];
}

/** @returns a time in UTC to the minute, such as `2026-12-29 14:05 UTC`. */
function toMinute(atMs: number): string {
  return `${new Date(atMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
