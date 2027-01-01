import { statuspageApi, statuspageLists } from '../constants/statuspage-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem, IImportListProgress } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type {
  ISourceAnswer,
  ISourceApiClientParts,
} from '../interfaces/i-source-api-client-parts.js';
import type { IStatuspageComponent } from '../interfaces/i-statuspage-component.js';
import type { IStatuspageIncident } from '../interfaces/i-statuspage-incident.js';
import type { IStatuspageList } from '../interfaces/i-statuspage-list.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';
import { splitByIds } from './import-id.function.js';
import type { ImportStagingService } from './import-staging.service.js';
import { resolveImportZone } from './import-time-zone.function.js';
import type { ImportUptimeReaderService } from './import-uptime-reader.service.js';
import { assertAnswered, requireRows, toLastIds } from './source-answer.function.js';
import type { StatuspageAccountService } from './statuspage-account.service.js';

/** The states of a maintenance that is over. The list says `postmortem` once there is one. */
const closedStates = ['completed', 'postmortem'];

/** Reads a Statuspage account, a hundred rows at a time (F50, design part 3 §13). Its answers are staged as they are. */
export class StatuspageSourceReader implements IImportSourceReader {
  /** @inheritdoc */
  readonly api = statuspageApi;

  /**
   * @param accounts - knows the pages of an account.
   * @param staging - keeps what was read.
   * @param uptimes - reads the downtime of past days.
   */
  constructor(
    private readonly accounts: Pick<StatuspageAccountService, 'listPages'>,
    private readonly staging: ImportStagingService,
    private readonly uptimes: ImportUptimeReaderService,
  ) {}

  /** @inheritdoc */
  listPages(
    request: Pick<ISourceApiClientParts, 'apiKey' | 'signal'>,
  ): Promise<readonly IAccountPage[]> {
    return this.accounts.listPages(request);
  }

  /** @inheritdoc */
  async readAccount(run: IImportRun): Promise<void> {
    for (const list of statuspageLists) await this.readList(run, list);
    await this.readOpenMaintenances(run);
    await this.readUptimes(run);
  }

  /** Reads one list from where it stands to its end. */
  private async readList(run: IImportRun, list: IStatuspageList): Promise<void> {
    for (;;) {
      const progress = await this.staging.find(run.importId, ImportItemKind.list, list.kind);
      if (progress?.state === ImportItemState.read) return;
      await this.readPage(run, list, progress?.document ?? toBeginning(list));
    }
  }

  /** Reads one page of a list, and writes its rows together with how far the list is now. */
  private async readPage(
    run: IImportRun,
    list: IStatuspageList,
    { lastIds: idsBefore, nextPage: page }: IImportListProgress,
  ): Promise<void> {
    const path = `/pages/${encodeURIComponent(run.pageId)}${toPagePath(list, page)}`;
    const answer = await run.client.read(path, idsBefore);
    if (list.kind === ImportItemKind.page) assertPageIsThere(path, answer.status);
    const isRefused = answer.status === 403;
    if (!isRefused) assertAnswered(statuspageApi.source, path, answer);
    const found = isRefused ? [] : toItems(run.pageId, list, path, answer);
    const { items, unusable } = splitByIds(found);
    // Only an empty page is surely the last one: Statuspage may give fewer rows at a time than it is asked for.
    const isLast = list.paging === null || found.length === 0;
    await this.staging.save(run.importId, [
      ...items,
      ...unusable,
      ...(await this.planQuestions(run, list.kind, items)),
      toProgressItem(list.kind, { ...toLastIds(answer), nextPage: page + 1, isRefused }, isLast),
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
      if (!isGone) assertAnswered(statuspageApi.source, path, answer);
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
  const problem = status === 403 ? SourceProblem.keyRefused : SourceProblem.pageMissing;
  throw new SourceUnreadableException(statuspageApi.source, problem, path, status);
}

/** @returns the rows of an answer, under the page's id when it is a single object. */
function toItems(
  pageId: string,
  { kind, paging }: IStatuspageList,
  path: string,
  answer: ISourceAnswer,
): IImportItem[] {
  const found =
    paging === null
      ? [{ externalId: pageId, document: answer.document }]
      : requireRows(statuspageApi.source, path, answer).map((row) => ({
          externalId: row.id,
          document: row,
        }));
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
