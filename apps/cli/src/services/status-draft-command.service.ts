import {
  cliResultSchemaVersion,
  CryptoRandom,
  type IApiIncident,
  type IApiIncidentChangeResult,
  type IStatusAdminCall,
  type StatusAdminClientService,
} from '@stainlex/core';
import { createStatusId } from '@stainlex/status';
import type { Command } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusAdminSession } from '../interfaces/i-status-admin-session.js';
import type { IStatusDraftCommandOptions } from '../interfaces/i-status-draft-command-options.js';
import type {
  IStatusDraftChangeJsonReport,
  IStatusDraftListJsonReport,
} from '../interfaces/i-status-draft-json-report.js';
import { collectValues } from './collect-values.function.js';
import {
  describeDraftDecision,
  describeDraftPlan,
  type DraftVerb,
  listDraftText,
} from './describe-status-draft.function.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { readStatusClaims } from './find-status-component.function.js';
import { readOpenState } from './read-open-state.function.js';
import { readTell } from './read-tell.function.js';
import { runStatusAction } from './run-status-action.function.js';
import type { StatusAdminService } from './status-admin.service.js';

const idHelp = 'its id; not needed while only one is waiting';

/**
 * Adds `stainlex status draft` to the `status` group (F50, design appendix §C): the drafts that the monitor's checks prepared,
 * for a person or a script to publish or to dismiss.
 */
export class StatusDraftCommandService {
  /**
   * @param reporter - prints the drafts and what came of them.
   * @param adminService - opens the admin.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly adminService: StatusAdminService,
  ) {}

  /**
   * Adds `draft` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the admin for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const draft = status
      .command('draft')
      .summary('List the drafts of incidents, and publish or dismiss them.')
      .description(
        'List the incidents that your checks prepared and nobody has published, and publish or dismiss them. Readers see nothing of a draft.',
      );
    this.registerList(draft, commandRun);
    this.registerPublish(draft, commandRun);
    this.registerDismiss(draft, commandRun);
  }

  private registerList(draft: Command, commandRun: ICommandRun): void {
    const command = draft
      .command('list')
      .summary('List the drafts that wait for a decision.')
      .description('List the drafts that wait for a decision, the newest first, 100 at most.');
    this.adminService.addAdminOption(command).action(async () => {
      await this.run(command, commandRun, async ({ client }) => {
        const drafts = await client.read<IApiIncident[]>('/drafts');
        const report: IStatusDraftListJsonReport = {
          schemaVersion: cliResultSchemaVersion,
          ...{ adminAddress: client.adminAddress, drafts },
        };
        const lines = drafts.flatMap((one) => [`${one.id}  ${one.name}`, ...listDraftText(one)]);
        return [report, lines.length === 0 ? [statusAdminWords.refusals.noDrafts] : lines];
      });
    });
  }

  private registerPublish(draft: Command, commandRun: ICommandRun): void {
    const command = draft
      .command('publish')
      .summary('Publish a draft as an incident.')
      .description(
        'Publish a draft as an incident on your status page. Without --message readers get the text of the draft.',
      )
      .argument('[id]', idHelp)
      .option(
        '--component <name=status>',
        'a component and its status, such as "Payments API=major outage"; repeat it for more',
        collectValues,
        [],
      )
      .option('--message <text>', "what readers should know, in Markdown (default: the draft's)")
      .option('--state <state>', 'investigating, identified or monitoring', 'investigating')
      .option('--dry-run', 'show the draft and what would be sent, and change nothing')
      .option('--tell <whom>', 'whom to email: everyone or none');
    this.adminService
      .addAdminOption(command)
      .action(async (id: string | undefined, options: IStatusDraftCommandOptions) => {
        await this.decide(command, commandRun, ['publish', id], (client) =>
          buildIncident(options, client),
        );
      });
  }

  private registerDismiss(draft: Command, commandRun: ICommandRun): void {
    const command = draft
      .command('dismiss')
      .summary('Dismiss a draft, which readers never see.')
      .description(
        'Dismiss a draft. Readers never see it, and no new draft comes while the same failure goes on.',
      )
      .argument('[id]', idHelp)
      .option('--dry-run', 'show the draft, and change nothing');
    this.adminService.addAdminOption(command).action(async (id: string | undefined) => {
      await this.decide(command, commandRun, ['dismiss', id], () => Promise.resolve(null));
    });
  }

  /** Publishes or dismisses a draft. */
  private async decide(
    command: Command,
    commandRun: ICommandRun,
    [verb, id]: readonly [DraftVerb, string | undefined],
    buildBody: (client: StatusAdminClientService) => Promise<object | null>,
  ): Promise<void> {
    const { dryRun: isDryRun = false } = command.opts<IStatusDraftCommandOptions>();
    await this.run(command, commandRun, async ({ adminArguments, client }) => {
      const draft = await findDraft(id, client);
      const body = await buildBody(client);
      const path = `/drafts/${encodeURIComponent(draft.id)}/${verb}`;
      const call: IStatusAdminCall = { method: 'POST', path, body };
      const incident: IApiIncident & Partial<IApiIncidentChangeResult> = isDryRun
        ? draft
        : await client.write<IApiIncident & IApiIncidentChangeResult>(
            call,
            createStatusId(new CryptoRandom()),
          );
      const report: IStatusDraftChangeJsonReport = {
        ...{ schemaVersion: cliResultSchemaVersion, adminAddress: client.adminAddress },
        isRecorded: !isDryRun,
        publicAddress: isDryRun || verb === 'dismiss' ? null : incident.shortlink,
        ...{ incident, sent: body ?? {} },
      };
      const lines = isDryRun
        ? describeDraftPlan(verb, draft, body)
        : describeDraftDecision(verb, incident, adminArguments);
      return [report, lines];
    });
  }

  /** Does the work of a command and prints what it gives: a JSON document, or lines. */
  private async run(
    command: Command,
    commandRun: ICommandRun,
    work: (session: IStatusAdminSession) => Promise<readonly [object, readonly string[]]>,
  ): Promise<void> {
    const isJson = command.optsWithGlobals<ICliOptions>().format === OutputFormat.json;
    await runStatusAction(command, commandRun, this.reporter, async () => {
      const [report, lines] = await this.adminService.use(command, commandRun, work);
      this.reporter.writeOut(`${isJson ? JSON.stringify(report, null, 2) : lines.join('\n')}\n`);
    });
  }
}

/** Finds the draft a command is about: the one that was named, or the only one. */
async function findDraft(
  typed: string | undefined,
  client: StatusAdminClientService,
): Promise<IApiIncident> {
  const drafts = await client.read<IApiIncident[]>('/drafts');
  const [only, ...others] =
    typed === undefined ? drafts : drafts.filter(({ id }) => id === typed.trim());
  if (only !== undefined && others.length === 0) return only;
  const { draftNotNamed, draftsWaiting, draftUnknown, noDrafts } = statusAdminWords.refusals;
  const names = drafts.map(({ id, name }) => `${id} (${name})`).join(', ');
  const waiting = drafts.length === 0 ? noDrafts : draftsWaiting(names);
  throw new StatusCommandRefusedException(
    typed === undefined ? draftNotNamed(waiting) : draftUnknown(typed, waiting),
  );
}

/** @returns what is sent with a draft that is published. The names of components are looked up only when there are some. */
async function buildIncident(
  { component = [], message, state, tell }: IStatusDraftCommandOptions,
  client: StatusAdminClientService,
): Promise<object> {
  const status = readOpenState(state);
  const isTold = readTell(tell);
  const known = component.length === 0 ? [] : (await client.readPage()).model.components;
  const claims = readStatusClaims(component, known).map((claim) => [claim.id, claim.status]);
  return {
    incident: {
      ...{ status, body: message, deliver_notifications: isTold },
      ...(claims.length === 0 ? {} : { components: Object.fromEntries(claims) as object }),
    },
  };
}
