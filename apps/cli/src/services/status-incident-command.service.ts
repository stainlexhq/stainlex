import {
  buildUsualResolvedMessage,
  EmergencyAction,
  EventKind,
  type IAddUpdateFields,
  type ICommandTimes,
  IncidentState,
  type ISiteComponent,
  type ISiteModel,
  pageWords,
} from '@stainlex/status';
import type { Command } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusChangePlan } from '../interfaces/i-status-change-plan.js';
import type { IStatusIncidentCommandOptions } from '../interfaces/i-status-incident-command-options.js';
import { collectValues } from './collect-values.function.js';
import { readStatusClaims } from './find-status-component.function.js';
import { findStatusEvent } from './find-status-event.function.js';
import { readOpenState } from './read-open-state.function.js';
import type { StatusChangeService } from './status-change.service.js';
import { readCommandZones } from './status-emergency.service.js';
import type { StatusIncidentReadCommandService } from './status-incident-read-command.service.js';

const componentFlag = '--component <name=status>';
const componentHelp =
  'a component and its status, such as "Payments API=major outage"; repeat it for more';
const idHelp = 'its id or the address of its page; not needed while only one is open';

/** What an update says, by its state, when nobody writes a text. */
const usualTexts: ReadonlyMap<string, string> = new Map(Object.entries(pageWords.usualUpdates));

/** Adds `stainlex status incident` to the `status` group (F50, design appendix §C): open, update and resolve an incident. */
export class StatusIncidentCommandService {
  /**
   * @param changeService - makes the change and reports it.
   * @param readCommandService - adds the commands that only read.
   */
  constructor(
    private readonly changeService: StatusChangeService,
    private readonly readCommandService: StatusIncidentReadCommandService,
  ) {}

  /**
   * Adds `incident` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the status page for, and whose exit code they set.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const incident = status
      .command('incident')
      .summary('Put an incident on the page, update it and resolve it.')
      .description(
        'Put an incident on your status page, update it and resolve it. The commands work through your admin, with an API key. While it is down, add `--without-admin`: they then write straight to the store of the page.',
      );
    this.registerOpen(incident, commandRun);
    this.registerUpdate(incident, commandRun);
    this.registerResolve(incident, commandRun);
    this.readCommandService.register(incident, commandRun);
  }

  private registerOpen(incident: Command, commandRun: ICommandRun): void {
    const command = incident
      .command('open')
      .summary('Put a new incident on the page.')
      .description(
        'Put a new incident on your status page. The title is all it needs. Say which components are affected with `--component`, and the page shows them as such.',
      )
      .argument('<title>', 'what is wrong, such as "Card payments are failing"')
      .option(componentFlag, componentHelp, collectValues, [])
      .option(
        '--message <text>',
        'what readers should know, in Markdown (default: a usual sentence)',
      )
      .option('--state <state>', 'investigating, identified or monitoring', 'investigating')
      .option(
        '--started-at <time>',
        "when it began, such as 14:05 or 2027-01-10T14:05, on the page's clock (default: now)",
      )
      .option('--backfill', 'record a past incident, which is resolved; needs --started-at');
    this.changeService
      .addWriteOptions(command)
      .action(async (title: string, options: IStatusIncidentCommandOptions) => {
        const { commandTimeService } = await commandRun.stainlexCore.loadStatus();
        const isStateTyped = command.getOptionValueSource('state') === 'cli';
        await this.changeService.change(command, commandRun, (page) => {
          assertBackfillFits(options, isStateTyped);
          return planOpening(title, options, page, commandTimeService);
        });
      });
  }

  private registerUpdate(incident: Command, commandRun: ICommandRun): void {
    const command = incident
      .command('update')
      .summary('Add an update to an incident.')
      .description(
        'Add an update to an incident on your status page. Give a text, a new state, a new status of a component, or all of them.',
      )
      .argument('[id]', idHelp)
      .option(componentFlag, componentHelp, collectValues, [])
      .option(
        '--message <text>',
        'what readers should know, in Markdown (default: a usual sentence)',
      )
      .option('--state <state>', 'investigating, identified or monitoring (default: as it is)');
    this.changeService
      .addWriteOptions(command)
      .action(async (id: string | undefined, options: IStatusIncidentCommandOptions) => {
        await this.changeService.change(command, commandRun, (page) =>
          planUpdate(id, options, page),
        );
      });
  }

  private registerResolve(incident: Command, commandRun: ICommandRun): void {
    const command = incident
      .command('resolve')
      .summary('Resolve an incident.')
      .description(
        'Resolve an incident on your status page. Its components then show as working again, unless something else that is open says otherwise.',
      )
      .argument('[id]', idHelp)
      .option('--message <text>', 'the last update, in Markdown (default: a usual sentence)');
    this.changeService
      .addWriteOptions(command)
      .action(async (id: string | undefined, options: IStatusIncidentCommandOptions) => {
        await this.changeService.change(command, commandRun, ({ events }) => {
          const incident = findStatusEvent(id, EventKind.incident, events);
          const usualText = buildUsualResolvedMessage(incident.components.map(({ name }) => name));
          return {
            change: {
              action: EmergencyAction.resolve,
              fields: { message: options.message ?? usualText },
            },
            incidentId: incident.id,
            readBack: [],
          };
        });
      });
  }
}

/** Works out a new incident. */
function planOpening(
  title: string,
  { backfill, component, message, startedAt, state: typedState }: IStatusIncidentCommandOptions,
  page: ISiteModel,
  times: ICommandTimes,
): IStatusChangePlan {
  const isBackfilled = backfill === true;
  const state = isBackfilled ? IncidentState.resolved : readOpenState(typedState);
  const start =
    startedAt === undefined ? null : times.readPastMoment(startedAt, readCommandZones(page));
  return {
    change: {
      action: EmergencyAction.openIncident,
      fields: {
        ...{ name: title, state, message: message ?? usualTexts.get(state) ?? '' },
        ...toClaims(component, page.components),
        ...(start === null ? {} : { startedAt: new Date(start.startMs).toISOString() }),
      },
    },
    incidentId: null,
    readBack: start?.readBack ?? [],
    isBackfilled,
  };
}

/** Refuses what does not go with `--backfill`. */
function assertBackfillFits(
  { backfill, startedAt, withoutAdmin }: IStatusIncidentCommandOptions,
  isStateTyped: boolean,
): void {
  if (backfill !== true) return;
  const { backfillIsOver, backfillNeedsAdmin, backfillNeedsStart } = statusAdminWords.refusals;
  if (withoutAdmin === true) throw new StatusCommandRefusedException(backfillNeedsAdmin);
  if (startedAt === undefined) throw new StatusCommandRefusedException(backfillNeedsStart);
  if (isStateTyped) throw new StatusCommandRefusedException(backfillIsOver);
}

/** Works out an update. Without a text it says the usual sentence of its state. */
function planUpdate(
  id: string | undefined,
  { component, message, state: typedState }: IStatusIncidentCommandOptions,
  page: ISiteModel,
): IStatusChangePlan {
  if (message === undefined && typedState === undefined && component.length === 0) {
    throw new StatusCommandRefusedException(statusCommandWords.refusals.nothingToAdd);
  }
  const incident = findStatusEvent(id, EventKind.incident, page.events);
  const change = typedState === undefined ? {} : { state: readOpenState(typedState) };
  const usualText = usualTexts.get(change.state ?? incident.state) ?? '';
  const claims = toClaims(component, page.components);
  return {
    change: {
      action: EmergencyAction.addUpdate,
      fields: { ...change, message: message ?? usualText, ...claims },
    },
    incidentId: incident.id,
    readBack: [],
  };
}

/** @returns what is said of components, as a field that is left out when nothing is. */
function toClaims(
  typed: readonly string[],
  components: readonly ISiteComponent[],
): Pick<IAddUpdateFields, 'components'> {
  return typed.length === 0 ? {} : { components: readStatusClaims(typed, components) };
}
