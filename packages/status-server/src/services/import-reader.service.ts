import { type IStatusStore, LeaseName } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { statuspageApi, statuspageLists } from '../constants/statuspage-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import { StatuspageUnreadableException } from '../exceptions/statuspage-unreadable.exception.js';
import type { IImportItem, IImportListProgress } from '../interfaces/i-import-item.js';
import type { IImportReading, IImportRequest, IImportRun } from '../interfaces/i-import-reading.js';
import type {
  IStatuspageAnswer,
  IStatuspageClientParts,
} from '../interfaces/i-statuspage-client-parts.js';
import type { IStatuspageComponent } from '../interfaces/i-statuspage-component.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import type { IStatuspageList } from '../interfaces/i-statuspage-list.js';
import { splitByIds } from './import-id.function.js';
import type { ImportStagingService } from './import-staging.service.js';
import { resolveImportZone } from './import-time-zone.function.js';
import type { ImportUptimeReaderService } from './import-uptime-reader.service.js';
import { assertAnswered, requireRows } from './statuspage-answer.function.js';
import { StatuspageClient } from './statuspage-client.service.js';

/** The states of a maintenance that is over. The list says `postmortem` once there is one. */
const closedStates = ['completed', 'postmortem'];

/**
 * Reads a whole Statuspage account into the staging table, slowly (F50, design part 3 §13).
 *
 * @remarks
 * It changes nothing that anybody sees. At most a hundred rows are in memory at a time. A stop at any moment, a crash included,
 * costs at most the request that was under way: the next reading of the same page goes on from there. A list that was read more than an
 * hour before is read again, since what it had may have changed. A lease keeps two readings apart. Every list is read until an empty page:
 * one that gives the same rows twice in a row, in any order, or more pages than any account has, stops the reading.
 */
export class ImportReaderService {
  /**
   * @param leases - keeps imports apart.
   * @param staging - keeps what was read.
   * @param uptimes - reads the downtime of past days.
   * @param clientParts - what calls Statuspage.
   */
  constructor(
    private readonly leases: IStatusStore['leases'],
    private readonly staging: ImportStagingService,
    private readonly uptimes: ImportUptimeReaderService,
    private readonly clientParts: Pick<IStatuspageClientParts, 'clock' | 'httpRequester' | 'pause'>,
  ) {}

  /**
   * Reads what of an account is not read yet. `finishedKeptMs` says when to read it afresh.
   *
   * @param request - the page, the key and what stops the reading.
   * @returns the import, and whether everything is read.
   * @throws {ImportUnderWayException} when another import runs.
   * @throws {StatuspageUnreadableException} when Statuspage cannot be read. What was read stays.
   */
  async read({ apiKey, finishedKeptMs, pageId, signal }: IImportRequest): Promise<IImportReading> {
    const lease = await this.leases.take(LeaseName.import);
    if (lease === null) throw new ImportUnderWayException();
    try {
      const importId = await this.staging.open(pageId, finishedKeptMs);
      await this.forgetOld(importId, pageId);
      const beforeRequest = async (): Promise<void> => {
        if (!(await this.leases.renew(lease))) throw new ImportUnderWayException();
      };
      const client = new StatuspageClient({ ...this.clientParts, apiKey, signal, beforeRequest });
      return { importId, isComplete: await this.readRest({ importId, pageId, client }, signal) };
    } finally {
      await this.leases.giveUp(lease);
    }
  }

  /** Forgets what a stopped reading had read long ago. One that is finished stays as it is: the caller has said how old it may be. */
  private async forgetOld(importId: string, pageId: string): Promise<void> {
    const start = await this.staging.find(importId, ImportItemKind.import, pageId);
    if (start?.state === ImportItemState.read) return;
    const nowMs = this.clientParts.clock.now().getTime();
    await this.staging.forgetOld(importId, nowMs - importRules.staleAfterMs);
  }

  /** Reads everything that waits. @returns whether nothing is left. */
  private async readRest(run: IImportRun, signal: AbortSignal): Promise<boolean> {
    try {
      for (const list of statuspageLists) await this.readList(run, list);
      await this.readOpenMaintenances(run);
      await this.readUptimes(run);
      await this.staging.finish(run.importId);
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      throw error;
    }
  }

  /** Reads one list from where it stands to its end. */
  private async readList(run: IImportRun, list: IStatuspageList): Promise<void> {
    for (;;) {
      const progress = await this.staging.find(run.importId, ImportItemKind.list, list.kind);
      if (progress?.state === ImportItemState.read) return;
      await this.readPage(run, list, progress?.document ?? toBeginning(list));
    }
  }

  /** Reads the next page of a list, and writes its rows together with how far the list is now. */
  private async readPage(
    run: IImportRun,
    list: IStatuspageList,
    { lastIds: idsBefore, nextPage: page }: IImportListProgress,
  ): Promise<void> {
    const path = `/pages/${encodeURIComponent(run.pageId)}${toPagePath(list, page)}`;
    assertHasEnd(path, page <= importRules.listPagesAtMost);
    const answer = await run.client.read(path);
    if (list.kind === ImportItemKind.page) assertPageIsThere(path, answer.status);
    const isRefused = answer.status === 403;
    if (!isRefused) assertAnswered(path, answer);
    const found = isRefused ? [] : toItems(run.pageId, list, path, answer);
    const lastIds = JSON.stringify(found.map(({ externalId }) => externalId).sort());
    assertHasEnd(path, found.length === 0 || lastIds !== idsBefore);
    const { items, unusable } = splitByIds(found);
    // Only an empty page is surely the last one: Statuspage may give fewer rows at a time than it is asked for.
    const isLast = list.paging === null || found.length === 0;
    await this.staging.save(run.importId, [
      ...items,
      ...unusable,
      ...(await this.planQuestions(run, list.kind, items)),
      toProgressItem(list.kind, { nextPage: page + 1, isRefused, lastIds }, isLast),
    ]);
  }

  /** @returns the rows about which something must be asked beside the lists. */
  private async planQuestions(
    { importId, pageId }: IImportRun,
    kind: ImportItemKind,
    items: readonly IImportItem[],
  ): Promise<IImportItem[]> {
    if (kind === ImportItemKind.incident) {
      return items.filter(isOpenMaintenance).map(({ externalId }) => ({
        kind: ImportItemKind.openMaintenance,
        externalId,
        state: ImportItemState.waiting,
        document: null,
      }));
    }
    if (kind !== ImportItemKind.component) return [];
    const page = await this.staging.find(importId, ImportItemKind.page, pageId);
    const components = items.map(({ document }) => document as IStatuspageComponent);
    const zoneId = resolveImportZone(page?.document.time_zone ?? '');
    return this.uptimes.planMissing(importId, components, zoneId);
  }

  /** Reads each maintenance that is not over by itself. One that was deleted meanwhile stays `null`. */
  private async readOpenMaintenances(run: IImportRun): Promise<void> {
    const { importId, pageId, client } = run;
    const kind = ImportItemKind.openMaintenance;
    for (;;) {
      const item = await this.staging.findWaiting(importId, kind);
      if (item === null) return;
      const path = `/pages/${encodeURIComponent(pageId)}/incidents/${encodeURIComponent(item.externalId)}`;
      const answer = await client.read(path);
      const isGone = answer.status === 404;
      if (!isGone) assertAnswered(path, answer);
      const document = isGone ? null : (answer.document as unknown as IStatuspageIncident);
      await this.staging.save(importId, [{ ...item, state: ImportItemState.read, document }]);
    }
  }

  /** Reads the downtime of the components, range after range. */
  private async readUptimes(run: IImportRun): Promise<void> {
    for (const kind of [ImportItemKind.uptime, ImportItemKind.dayUnderWay] as const) {
      let item = await this.staging.findWaiting(run.importId, kind);
      while (item !== null) {
        await this.uptimes.readRange(run, item);
        item = await this.staging.findWaiting(run.importId, kind);
      }
    }
  }
}

/** @returns the path of one page of a list, below the address of the page it belongs to. */
function toPagePath({ path, paging }: IStatuspageList, page: number): string {
  if (paging === null) return path;
  const joint = path.includes('?') ? '&' : '?';
  return `${path}${joint}${paging.sizeName}=${String(statuspageApi.pageSize)}&page=${String(page)}`;
}

/** Throws when the settings of the page are refused: then there is nothing to read. */
function assertPageIsThere(path: string, status: number): void {
  if (status !== 403 && status !== 404) return;
  const problem = status === 403 ? StatuspageProblem.keyRefused : StatuspageProblem.pageMissing;
  throw new StatuspageUnreadableException(problem, path, status);
}

/** Throws when a list would never give an empty page. */
function assertHasEnd(path: string, hasEnd: boolean): void {
  if (!hasEnd) throw new StatuspageUnreadableException(StatuspageProblem.listEndless, path, 200);
}

/** @returns the rows of an answer, under the page's id when it is a single object. */
function toItems(
  pageId: string,
  { kind, paging }: IStatuspageList,
  path: string,
  answer: IStatuspageAnswer,
): IImportItem[] {
  const found =
    paging === null
      ? [{ externalId: pageId, document: answer.document }]
      : requireRows(path, answer).map((row) => ({ externalId: row.id, document: row }));
  return found.map(({ document, externalId }) => ({
    kind,
    externalId,
    state: ImportItemState.read,
    document: document as unknown as IImportItem['document'],
  }));
}

/** @returns how far a list is of which nothing is read. */
function toBeginning({ paging }: IStatuspageList): IImportListProgress {
  return { nextPage: paging?.firstPage ?? 0, isRefused: false };
}

/** @returns how far a list is, as a row. */
function toProgressItem(
  listKind: ImportItemKind,
  document: IImportListProgress,
  isLast: boolean,
): IImportItem {
  return {
    kind: ImportItemKind.list,
    externalId: listKind,
    state: isLast ? ImportItemState.read : ImportItemState.waiting,
    document,
  };
}

/** @returns whether a row of the incidents is a maintenance that is not over. */
function isOpenMaintenance({ document }: IImportItem): boolean {
  const { scheduled_for, status } = document as IStatuspageIncident;
  return scheduled_for !== null && !closedStates.includes(status);
}
