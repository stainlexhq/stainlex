import {
  cliResultSchemaVersion,
  CryptoRandom,
  type IApiChangeResult,
  type IApiFoundPage,
  type IApiFoundPages,
  type IApiLinkedPage,
  type StatusAdminClientService,
} from '@stainlex/core';
import { createStatusId } from '@stainlex/status';
import type { Command } from 'commander';

import { statusAdminWords } from '../constants/status-admin-words.constant.js';
import { statusHubWords as words } from '../constants/status-hub-words.constant.js';
import { OutputFormat } from '../enums/output-format.enum.js';
import { StatusCommandRefusedException } from '../exceptions/status-command-refused.exception.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { ICommandRun } from '../interfaces/i-command-run.js';
import type { IStatusHubAddOptions } from '../interfaces/i-status-hub-command-options.js';
import type {
  IStatusHubAddition,
  IStatusHubAddJsonReport,
  IStatusHubListJsonReport,
  IStatusHubRemoveJsonReport,
} from '../interfaces/i-status-hub-json-report.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import { runStatusAction } from './run-status-action.function.js';
import type { StatusAdminService } from './status-admin.service.js';

/** How many addresses the admin looks up in one call. */
const lookedUpAtOnce = 30;

/** What a command prints: its JSON document, and its lines. */
type HubReport = readonly [object, readonly string[]];

/**
 * Adds `stainlex status hub` to the `status` group (F50, hub design H3.4): the other status pages that a page lists, through the
 * API of its admin.
 */
export class StatusHubCommandService {
  /**
   * @param reporter - prints the pages.
   * @param adminService - opens the admin.
   */
  constructor(
    private readonly reporter: DiagnosticsReporterService,
    private readonly adminService: StatusAdminService,
  ) {}

  /**
   * Adds `hub` with its subcommands.
   *
   * @param status - the `status` command.
   * @param commandRun - the run the commands call the admin for.
   */
  register(status: Command, commandRun: ICommandRun): void {
    const hub = status
      .command('hub')
      .summary('List other status pages on yours, add them and remove them.')
      .description(
        'List other status pages on yours, each with its state: those of your products, or of the services you depend on. Your admin reads each of them once a minute.',
      );
    this.registerList(hub, commandRun);
    this.registerAdd(hub, commandRun);
    this.registerRemove(hub, commandRun);
  }

  private registerList(hub: Command, commandRun: ICommandRun): void {
    const command = hub
      .command('list')
      .summary('List the status pages of the hub with their states.')
      .description(
        'List the status pages of the hub in their order, with what readers see of each. The ids are what `status hub remove` takes.',
      );
    this.adminService.addAdminOption(command).action(async () => {
      await this.run(command, commandRun, async (client) => {
        const linkedPages = await readPages(client);
        const report: IStatusHubListJsonReport = {
          ...{ schemaVersion: cliResultSchemaVersion, adminAddress: client.adminAddress },
          linkedPages,
        };
        const lines = linkedPages.flatMap(describePage);
        return [report, lines.length === 0 ? [words.empty] : lines];
      });
    });
  }

  private registerAdd(hub: Command, commandRun: ICommandRun): void {
    const command = hub
      .command('add')
      .summary('Add status pages to the hub by their addresses.')
      .description(
        'Add status pages to the hub by their addresses. Your admin looks all of them up first. If one cannot be added, none is, and the command says why. One that the hub has already is left out, so you can run the same command again.',
      )
      .argument('<address...>', 'the address of a status page, such as status.example.com')
      .option('--name <name>', "what readers see (default: the page's own name); for one address")
      .option('--group <group>', 'the word that they stand under, new or known')
      .option('--link-only', 'list them as links without a state')
      .option('--dry-run', 'look them up and show what would be added, and change nothing');
    this.adminService
      .addAdminOption(command)
      .action(async (addresses: string[], options: IStatusHubAddOptions) => {
        await this.run(command, commandRun, (client) => add(client, addresses, options));
      });
  }

  private registerRemove(hub: Command, commandRun: ICommandRun): void {
    const command = hub
      .command('remove')
      .summary('Remove a status page from the hub.')
      .description('Remove a status page from the hub. The page itself is not touched.')
      .argument('<id>', 'its id, from `status hub list`');
    this.adminService.addAdminOption(command).action(async (id: string) => {
      await this.run(command, commandRun, async (client) => {
        const removed = (await readPages(client)).find((page) => page.id === id);
        if (removed === undefined) throw new StatusCommandRefusedException(words.unknownId(id));
        const path = `/linked-pages/${encodeURIComponent(id)}`;
        const { publishing_problem: publishingProblem } = await client.write<IApiChangeResult>(
          { method: 'DELETE', path, body: null },
          createStatusId(new CryptoRandom()),
        );
        const report: IStatusHubRemoveJsonReport = {
          ...{ schemaVersion: cliResultSchemaVersion, adminAddress: client.adminAddress },
          ...{ removed, publishingProblem },
        };
        return [report, describeOutcome(words.removed(removed.name), publishingProblem)];
      });
    });
  }

  /** Does some work through the admin, and prints what it gives: as JSON, or its lines. */
  private async run(
    command: Command,
    commandRun: ICommandRun,
    work: (client: StatusAdminClientService) => Promise<HubReport>,
  ): Promise<void> {
    const { format } = command.optsWithGlobals<ICliOptions>();
    await runStatusAction(command, commandRun, this.reporter, () =>
      this.adminService.use(command, commandRun, async ({ client }) => {
        const [report, lines] = await work(client);
        const text =
          format === OutputFormat.json ? JSON.stringify(report, null, 2) : lines.join('\n');
        this.reporter.writeOut(`${text}\n`);
      }),
    );
  }
}

/** Looks the pages up, and adds them when all can be added. */
async function add(
  client: StatusAdminClientService,
  addresses: readonly string[],
  options: IStatusHubAddOptions,
): Promise<HubReport> {
  if (options.name !== undefined && addresses.length > 1) {
    throw new StatusCommandRefusedException(words.refusals.nameForOne);
  }
  const knownUrls = new Set((await readPages(client)).map(({ url }) => url));
  const found = await lookUp(client, addresses);
  const isListed = ({ url }: IApiFoundPage): boolean => url !== null && knownUrls.has(url);
  const wanted = found.filter((page) => !isListed(page));
  assertAddable(wanted, options);
  const planned = wanted.map((page) => toPlanned(page, options));
  const isRecorded = options.dryRun !== true;
  const outcome = isRecorded
    ? await addAll(client, planned)
    : { added: planned, publishingProblem: null };
  const report: IStatusHubAddJsonReport = {
    ...{ schemaVersion: cliResultSchemaVersion, adminAddress: client.adminAddress },
    ...{ isRecorded, ...outcome },
    alreadyListed: found.filter(isListed).map(({ address }) => address),
  };
  return [report, describeAddition(report)];
}

/** Adds pages one after the other: the admin looks each one up again, and does one look-up at a time. */
async function addAll(
  client: StatusAdminClientService,
  planned: readonly IStatusHubAddition[],
): Promise<Pick<IStatusHubAddJsonReport, 'added' | 'publishingProblem'>> {
  const added: IStatusHubAddition[] = [];
  let publishingProblem: string | null = null;
  for (const page of planned) {
    const saved = await addOne(client, page);
    const { group, id, is_read, name, status, url } = saved;
    added.push({ address: page.address, group, id, is_read, name, status, url });
    publishingProblem = saved.publishing_problem;
  }
  return { added, publishingProblem };
}

/** Adds one page. */
function addOne(
  client: StatusAdminClientService,
  { address, group, is_read, name }: IStatusHubAddition,
): Promise<IApiLinkedPage & IApiChangeResult> {
  const body = { linked_page: { url: address, name, group, is_read } };
  return client.write<IApiLinkedPage & IApiChangeResult>(
    { method: 'POST', path: '/linked-pages', body },
    createStatusId(new CryptoRandom()),
  );
}

/** @returns every page of the hub. It has 100 at most, which is one part of the list. */
function readPages(client: StatusAdminClientService): Promise<IApiLinkedPage[]> {
  return client.read<IApiLinkedPage[]>('/linked-pages');
}

/** @returns what the admin finds under the addresses, in their order. */
async function lookUp(
  client: StatusAdminClientService,
  addresses: readonly string[],
): Promise<IApiFoundPage[]> {
  const found: IApiFoundPage[] = [];
  for (let start = 0; start < addresses.length; start += lookedUpAtOnce) {
    const { linked_pages } = await client.write<IApiFoundPages>(
      {
        ...{ method: 'POST', path: '/linked-pages/preview' },
        body: { addresses: addresses.slice(start, start + lookedUpAtOnce) },
      },
      createStatusId(new CryptoRandom()),
    );
    found.push(...linked_pages);
  }
  return found;
}

/** Refuses the whole command when a page cannot be added, with the reason for each. */
function assertAddable(
  pages: readonly IApiFoundPage[],
  { linkOnly: isLinkOnly = false }: IStatusHubAddOptions,
): void {
  const silent = pages.filter(({ refusal, status }) => refusal === null && status === null);
  const missing = isLinkOnly ? [] : silent;
  const refused = pages.filter(({ refusal }) => refusal !== null);
  if (refused.length + missing.length === 0) return;
  const { linkOnlyHelps, notAddable } = words.refusals;
  const lines = [...refused, ...missing].map(
    ({ address, problem, refusal }) => `${address}: ${refusal ?? problem ?? ''}`,
  );
  const help = missing.length === 0 ? '' : linkOnlyHelps;
  throw new StatusCommandRefusedException(`${notAddable(lines)}${help}`.trimEnd());
}

/** @returns a found page as it would be added. */
function toPlanned(
  { address, name, status, url }: IApiFoundPage,
  { group, linkOnly: isLinkOnly = false, name: ownName }: IStatusHubAddOptions,
): IStatusHubAddition {
  return {
    ...{ id: null, address, name: ownName ?? name, is_read: !isLinkOnly },
    group: group ?? null,
    url: isLinkOnly || url === null ? address : url,
    status: isLinkOnly ? null : status,
  };
}

/** @returns what was added, or would be, as lines. */
function describeAddition({
  added,
  alreadyListed,
  isRecorded,
  publishingProblem,
}: IStatusHubAddJsonReport): readonly string[] {
  const listed = alreadyListed.length === 0 ? [] : [words.alreadyListed(alreadyListed.join(', '))];
  if (added.length === 0) return [words.nothingNew, ...listed];
  const pages = added.flatMap(describePage).map((line) => `  ${line}`);
  const intro = isRecorded ? describeOutcome(words.added, publishingProblem) : [words.wouldAdd];
  return [...intro, ...pages, ...listed];
}

/** @returns what a change did; when readers do not see it, why. */
function describeOutcome(done: string, publishingProblem: string | null): readonly string[] {
  return publishingProblem === null ? [done] : [statusAdminWords.savedOnly(publishingProblem)];
}

/** @returns a page as two lines: its id, name and state, then its address and its group. */
function describePage({
  group,
  id,
  name,
  status,
  url,
}: Pick<IStatusHubAddition, 'group' | 'id' | 'name' | 'status' | 'url'>): readonly string[] {
  const state = status === null ? words.linkOnly : words.states[status];
  return [
    `${id === null ? '' : `${id}  `}${name}: ${state}`,
    `  ${url}${group === null ? '' : `, in ${group}`}`,
  ];
}
