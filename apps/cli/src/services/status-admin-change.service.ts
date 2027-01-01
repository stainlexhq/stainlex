import type {
  IApiChangeResult,
  IApiComponent,
  IApiIncident,
  IApiIncidentChangeResult,
  StatusAdminClientService,
} from '@stainlex/core';
import { DomainException } from '@stainlex/diagnostics';
import { EmergencyAction, type EmergencyFile, type ISiteModel } from '@stainlex/status';
import type { Command } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusCommandWords } from '../constants/status-command-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { IAdminStatusChange } from '../interfaces/i-admin-status-change.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusAdminSession } from '../interfaces/i-status-admin-session.js';
import type { IStatusChangePlan, StatusChangePlanner } from '../interfaces/i-status-change-plan.js';
import type { IStatusWriteCommandOptions } from '../interfaces/i-status-write-command-options.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { readTell } from './read-tell.function.js';
import { describeAdminChange, toAdminChangeJsonReport } from './report-admin-change.function.js';
import type { StatusAdminService } from './status-admin.service.js';
import { toAdminCall } from './to-admin-call.function.js';

/** What the admin answers to a change. */
type ChangeAnswer = (IApiIncident | IApiComponent) &
  IApiChangeResult &
  Partial<IApiIncidentChangeResult>;

/** What became of a change. */
type ChangeOutcome = Pick<
  IAdminStatusChange,
  'change' | 'page' | 'peopleTold' | 'publishingProblem' | 'updateId'
>;

/**
 * Runs the commands that change the status page through its admin (F50, design part 3 §12): it reads the page, lets the
 * command work out its change, sends it and says what the page shows now.
 *
 * @remarks
 * The change is worked out as without the admin, so the two ways take the same words and say the same.
 */
export class StatusAdminChangeService {
  /**
   * @param reporter - prints what came of it.
   * @param adminService - opens the admin.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly adminService: StatusAdminService,
  ) {}

  /**
   * Makes a change.
   *
   * @param command - the command that was run, with its flags.
   * @param commandRun - the run.
   * @param plan - works out the change from the page.
   */
  async change(
    command: Command,
    commandRun: ICommandRun,
    plan: StatusChangePlanner,
  ): Promise<void> {
    const options = command.optsWithGlobals<IStatusWriteCommandOptions & ICliOptions>();
    if (options.store !== undefined || options.drill === true) {
      throw new StatusCommandRefusedException(statusCommandWords.refusals.flagNeedsNoAdmin);
    }
    const isTold = readTell(options.tell);
    const { stainlexCore } = commandRun;
    const { statusModule } = await stainlexCore.loadStatus();
    const rehearsals = statusModule.createChangeRehearsal(stainlexCore.version);
    const isJson = options.format === OutputFormat.json;
    await this.adminService.use(command, commandRun, async (session) => {
      const { model } = await session.client.readPage();
      const changePlan = plan(model);
      const { isBackfilled = false, readBack } = changePlan;
      assertTellFits(changePlan, options.tell);
      if (!isJson) readBack.forEach((line) => this.reporter.writeOut(`${line}\n`));
      const change = rehearsals.describeChange(changePlan, model);
      const isSaved = options.dryRun !== true;
      const rehearse = (): ISiteModel =>
        isBackfilled ? rehearsals.rehearsePast(change, model) : rehearsals.rehearse(change, model);
      const outcome = isSaved
        ? await this.send(session.client, change, { isBackfilled, isTold }, model)
        : { change, publishingProblem: null, page: rehearse(), updateId: change.id };
      this.report(
        { ...outcome, isSaved, readBack, ...describePlace(session, outcome, model) },
        isJson,
      );
    });
  }

  /** Sends a change, and reads what the page is after it. */
  private async send(
    client: StatusAdminClientService,
    planned: EmergencyFile,
    options: Parameters<typeof toAdminCall>[1],
    before: ISiteModel,
  ): Promise<ChangeOutcome> {
    const call = toAdminCall(planned, options);
    const answer = await client.write<ChangeAnswer>(call, planned.id);
    // The admin chooses the id of what is new.
    const isIncident = planned.action !== EmergencyAction.setComponent;
    const change = { ...planned, incidentId: isIncident ? answer.id : null };
    const page = await readPageAfter(client);
    const knownIds = new Set(before.events.flatMap(({ updates }) => updates.map(({ id }) => id)));
    const event = page?.events.find(({ id }) => id === change.incidentId);
    const updateId = event?.updates.find(({ id }) => !knownIds.has(id))?.id ?? null;
    const { people_told: peopleTold, publishing_problem: publishingProblem } = answer;
    return { change, peopleTold, publishingProblem, page, updateId };
  }

  private report(change: IAdminStatusChange, isJson: boolean): void {
    this.reporter.writeOut(
      isJson
        ? `${JSON.stringify(toAdminChangeJsonReport(change), null, 2)}\n`
        : `${describeAdminChange(change).join('\n')}\n`,
    );
  }
}

/** Reads the page after a change. The change is saved by then, so that the admin falls silent now is no failure of it. */
async function readPageAfter(client: StatusAdminClientService): Promise<ISiteModel | null> {
  try {
    return (await client.readPage()).model;
  } catch (error) {
    if (!(error instanceof DomainException)) throw error;
    return null;
  }
}

/** @returns where the change was made, and where readers see it. */
function describePlace(
  { adminArguments, client }: IStatusAdminSession,
  { change: { incidentId } }: ChangeOutcome,
  { page }: ISiteModel,
): Pick<IAdminStatusChange, 'adminAddress' | 'adminArguments' | 'publicAddress'> {
  const publicAddress = incidentId === null ? page.url : `${page.url}/incidents/${incidentId}`;
  return { adminAddress: client.adminAddress, adminArguments, publicAddress };
}

/** Refuses `--tell` for a component, of which nobody is told. */
function assertTellFits({ change }: IStatusChangePlan, tell: string | undefined): void {
  if (change.action === EmergencyAction.setComponent && tell !== undefined) {
    throw new StatusCommandRefusedException(statusAdminWords.refusals.tellNotComponent);
  }
}
