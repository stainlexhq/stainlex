import {
  buildUsualMessage,
  EmergencyAction,
  type EmergencyChange,
  EventKind,
  type IAddDowntimeFields,
  type ICommandTimes,
  type ICommandWindow,
  type ISiteEvent,
  type ISiteModel,
} from '@stainlex/status';
import { type Command, Option } from 'commander';

import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusChangePlan } from '../interfaces/i-status-change-plan.js';
import type {
  IStatusDowntimeAddOptions,
  IStatusDowntimeChangeOptions,
  IStatusDowntimeStepOptions,
} from '../interfaces/i-status-downtime-command-options.js';
import { collectValues } from './collect-values.function.js';
import { findStatusComponent } from './find-status-component.function.js';
import { findStatusEvent } from './find-status-event.function.js';
import { readCommandZones, type StatusEmergencyService } from './status-emergency.service.js';

const idHelp = 'its id or the address of its page; not needed while there is only one';
const messageHelp = 'what readers should know, in Markdown (default: a usual sentence)';
const startHelp =
  'when it starts: 2027-01-10T22:00, "10 Jan 22:00", 22:00 for today, or now; on the page\'s clock unless it has an offset such as +01:00';

/** The commands that move a downtime on, each with its action and its words. */
const steps = [
  {
    ...{ verb: 'start', action: EmergencyAction.startDowntime },
    summary: 'Start a planned downtime now.',
    description:
      'Start a planned downtime now, whatever its planned start. Its components then show as under maintenance.',
  },
  {
    ...{ verb: 'finish', action: EmergencyAction.finishDowntime },
    summary: 'Finish a downtime that is running.',
    description:
      'Finish a downtime that is running. Its components then show as working again, unless something else that is open says otherwise.',
  },
  {
    ...{ verb: 'cancel', action: EmergencyAction.cancelDowntime },
    summary: 'Call a downtime off.',
    description:
      'Call a downtime off. It stays on the page as cancelled, and does not start any more, also when the admin is back.',
  },
] as const;

/** Adds `stainlex status downtime` to the `status` group (F50, design appendix §C): plan downtime, move it and end it. */
export class StatusDowntimeCommandService {
  /** @param emergencyService - writes the change and reports it. */
  constructor(private readonly emergencyService: StatusEmergencyService) {}

  /**
   * Adds `downtime` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the status page for, and whose exit code they set.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const downtime = status
      .command('downtime')
      .summary('Plan downtime, move it, start it and end it.')
      .description(
        'Plan downtime on your status page, move it, start it and end it. For now this works only with `--without-admin`: straight to the store of the page, also while your admin is down.',
      );
    this.registerAdd(downtime, commandRun);
    this.registerChange(downtime, commandRun);
    steps.forEach((step) => this.registerStep(downtime, commandRun, step));
  }

  private registerAdd(downtime: Command, commandRun: ICommandRun): void {
    const command = downtime
      .command('add')
      .summary('Plan downtime.')
      .description(
        'Plan downtime on your status page. Before it writes anything, the command prints the time on your clock, in UTC and on the clock of the page.',
      )
      .argument('<title>', 'what is done, such as "Database upgrade"')
      .requiredOption('--start <time>', startHelp)
      .requiredOption('--for <length>', 'how long it is, such as 1h or 30 min')
      .option('--component <name>', 'a component it is about; repeat it for more', collectValues, [])
      .option('--message <text>', messageHelp);
    this.emergencyService
      .addWriteOptions(command)
      .action(async (title: string, options: IStatusDowntimeAddOptions) => {
        const { commandTimeService } = commandRun.stainlexCore.status;
        await this.emergencyService.change(command, commandRun, (page) =>
          planDowntime(title, options, page, commandTimeService),
        );
      });
  }

  private registerChange(downtime: Command, commandRun: ICommandRun): void {
    const command = downtime
      .command('change')
      .summary('Move a downtime, or make it longer or shorter.')
      .description(
        'Move a downtime on your status page, or make it longer or shorter. A new start keeps the length. Of one that is running only the end can change.',
      )
      .argument('[id]', idHelp)
      .option('--start <time>', startHelp)
      .option('--for <length>', 'the new length, such as 2h')
      .addOption(
        new Option('--extend <length>', 'how much later it ends, such as 30m').conflicts([
          'start',
          'for',
        ]),
      )
      .option('--message <text>', 'what readers should know, in Markdown (default: nothing)');
    this.emergencyService
      .addWriteOptions(command)
      .action(async (id: string | undefined, options: IStatusDowntimeChangeOptions) => {
        const { commandTimeService } = commandRun.stainlexCore.status;
        await this.emergencyService.change(command, commandRun, (page) =>
          planMove(id, options, page, commandTimeService),
        );
      });
  }

  private registerStep(
    downtime: Command,
    commandRun: ICommandRun,
    { action, description, summary, verb }: (typeof steps)[number],
  ): void {
    const command = downtime
      .command(verb)
      .summary(summary)
      .description(description)
      .argument('[id]', idHelp)
      .option('--message <text>', messageHelp);
    this.emergencyService
      .addWriteOptions(command)
      .action(async (id: string | undefined, { message }: IStatusDowntimeStepOptions) => {
        const fields = message === undefined ? {} : { message };
        await this.emergencyService.change(command, commandRun, (page) => ({
          change: { action, fields } satisfies EmergencyChange,
          incidentId: findDowntime(id, page).id,
          readBack: [],
        }));
      });
  }
}

/** Works out a new downtime. */
function planDowntime(
  title: string,
  { component, for: lengthText, message, start: startText }: IStatusDowntimeAddOptions,
  page: ISiteModel,
  times: ICommandTimes,
): IStatusChangePlan {
  const components = component.map((typed) => findStatusComponent(typed, page.components));
  const window = times.readWindow({ startText, lengthText }, readCommandZones(page));
  return {
    change: {
      action: EmergencyAction.addDowntime,
      fields: {
        name: title,
        message: message ?? buildUsualMessage(components.map(({ name }) => name)),
        ...(components.length === 0
          ? {}
          : { componentIds: [...new Set(components.map(({ id }) => id))] }),
        ...toWindowFields(window),
      },
    },
    incidentId: null,
    readBack: window.readBack,
  };
}

/** Works out how a downtime changes. */
function planMove(
  id: string | undefined,
  { extend: extraText, for: lengthText, message, start: startText }: IStatusDowntimeChangeOptions,
  page: ISiteModel,
  times: ICommandTimes,
): IStatusChangePlan {
  const isMoved = [startText, lengthText, extraText].some((typed) => typed !== undefined);
  if (!isMoved && message === undefined) {
    throw new StatusCommandRefusedException(statusCommandWords.refusals.nothingToChange);
  }
  const { id: incidentId, scheduledForMs, scheduledUntilMs, startedAtMs } = findDowntime(id, page);
  const present = {
    scheduledFor: scheduledForMs ?? startedAtMs,
    scheduledUntil: scheduledUntilMs ?? startedAtMs,
  };
  const window = isMoved
    ? times.moveWindow({ startText, lengthText, extraText }, present, readCommandZones(page))
    : null;
  const { scheduledFor, scheduledUntil } = window === null ? {} : toWindowFields(window);
  return {
    change: {
      action: EmergencyAction.changeDowntime,
      fields: {
        // The start of one that is running cannot change, so it is named only when it does.
        ...(startText === undefined ? {} : { scheduledFor }),
        ...(window === null ? {} : { scheduledUntil }),
        ...(message === undefined ? {} : { message }),
      },
    },
    incidentId,
    readBack: window?.readBack ?? [],
  };
}

/** @returns the downtime a command is about. */
function findDowntime(id: string | undefined, { events }: ISiteModel): ISiteEvent {
  return findStatusEvent(id, EventKind.maintenance, events);
}

/** @returns a window as a change says it. */
function toWindowFields({
  endMs,
  startMs,
}: ICommandWindow): Pick<IAddDowntimeFields, 'scheduledFor' | 'scheduledUntil'> {
  return {
    scheduledFor: new Date(startMs).toISOString(),
    scheduledUntil: new Date(endMs).toISOString(),
  };
}
