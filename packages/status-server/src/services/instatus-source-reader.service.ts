import type { IClock } from '@stainlex/writer-kit';

import { importRules } from '../constants/import-rules.constant.js';
import {
  instatusApi,
  instatusLists,
  instatusPagesPath,
} from '../constants/instatus-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem, IImportListProgress } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { IInstatusList } from '../interfaces/i-instatus-list.js';
import type {
  IInstatusPublicThings,
  IInstatusTaking,
  ILatestComponents,
  PublicComponents,
} from '../interfaces/i-instatus-reading.js';
import type { ISourceApiClientParts } from '../interfaces/i-source-api-client-parts.js';
import type { IImportSourceReader } from '../ports/import-source-reader.port.js';
import type { ImportLeftFactsService } from './import-left-facts.service.js';
import type { ImportStagingService } from './import-staging.service.js';
import type { InstatusAccountService } from './instatus-account.service.js';
import {
  isRoleRefused,
  readInstatusPages,
  requireInstatusRows,
  toInstatusListPath,
} from './instatus-answer.function.js';
import { toInstatusPage } from './instatus-page.function.js';
import { isEndlessList } from './list-page.function.js';
import { toLastIds } from './source-answer.function.js';
import { takeInstatusRows } from './instatus-thing.function.js';
import type { InstatusMaintenanceService } from './instatus-maintenance.service.js';
import type { InstatusPeopleReader } from './instatus-people-reader.service.js';
import type { InstatusPostmortemService } from './instatus-postmortem.service.js';
import type { InstatusPublicComponentService } from './instatus-public-component.service.js';
import type { InstatusRow } from './instatus-row.service.js';
import type { OutageUptimeService } from './outage-uptime.service.js';

/** What the reader of Instatus works with besides. */
interface IInstatusReaderParts {
  /** Knows what is here of that which stays behind. */
  leftFacts: Pick<ImportLeftFactsService, 'listKeptEvents'>;
  /** Finds out which maintenances everybody can see. */
  maintenances: InstatusMaintenanceService;
  /** Reads who is subscribed. */
  people: Pick<InstatusPeopleReader, 'askAccess' | 'read'>;
  /** Finds out which postmortems everybody can read. */
  postmortems: InstatusPostmortemService;
  /** Knows which components the public page shows. */
  publicComponents: InstatusPublicComponentService;
  /** Works the days out from the outages. */
  uptimes: OutageUptimeService;
}

/** One list, while it is read. */
interface IListTurn extends IInstatusList {
  /** What the public page showed when the reading of the components began or went on; empty for any other list. */
  components: PublicComponents;
}

const nothingTaken: IInstatusTaking = { items: [], hiddenIds: [], unknownNames: [] };

/** @returns how far a list is, with what of it stays behind so far. */
function toProgress(
  before: IImportListProgress | undefined,
  { hiddenIds, unknownNames }: IInstatusTaking,
  fields: Pick<IImportListProgress, 'isRefused' | 'lastIds' | 'nextPage' | 'readAtMs'>,
): IImportListProgress {
  const known = before?.unknownThings ?? { count: 0, names: [] };
  return {
    ...fields,
    hiddenCount: (before?.hiddenCount ?? 0) + hiddenIds.length,
    unknownThings: {
      count: known.count + unknownNames.length,
      names: [...known.names, ...unknownNames].slice(0, importRules.namedAtMost),
    },
  };
}

/**
 * Reads an Instatus account (F50, task 1908), a hundred rows at a time.
 *
 * @remarks
 * - **What the public page does not show never comes into the staging table,** in no field: Instatus lists private incidents and their
 *   outages among the others. They are counted, and nobody's name is kept; of the last page that came the ids wait until the next one
 *   is here. One that is on the page here, since it was public at an earlier import, is named for the team as it is called here.
 * - **A component that the public page does not show stays behind,** and its name is kept for the team.
 * - Each thing is turned into the shape that the rest of the import knows (`instatus-thing.function.ts`), field by field.
 * - **A list that the page can do without stays behind when it has no end,** as one that the key may not read. The report names both.
 * - **Whether the key may read who is subscribed is asked first,** before the reading that takes long. The people come last, so that the
 *   list is as new as it can be, and everything else is there without them.
 */
export class InstatusSourceReader implements IImportSourceReader {
  /** @inheritdoc */
  readonly api = instatusApi;

  /**
   * @param accounts - knows the pages of an account.
   * @param staging - keeps what was read.
   * @param parts - what it works with besides.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly accounts: Pick<InstatusAccountService, 'listPages'>,
    private readonly staging: ImportStagingService,
    private readonly parts: IInstatusReaderParts,
    private readonly clock: IClock,
  ) {}

  /** @inheritdoc */
  listPages(
    request: Pick<ISourceApiClientParts, 'apiKey' | 'signal'>,
  ): Promise<readonly IAccountPage[]> {
    return this.accounts.listPages(request);
  }

  /** @inheritdoc */
  async readAccount(run: IImportRun): Promise<void> {
    await this.parts.people.askAccess(run);
    await this.readSettings(run);
    for (const list of instatusLists) await this.readOrLeaveOut(run, list);
    await this.parts.uptimes.workOut(run.importId);
    await this.parts.people.read(run);
  }

  /** Reads the settings of the page, unless they are read. */
  private async readSettings({ client, importId, pageId }: IImportRun): Promise<void> {
    const { list, page: kind } = ImportItemKind;
    if ((await this.staging.find(importId, list, kind)) !== null) return;
    for await (const rows of readInstatusPages(client)) {
      const row = rows.find((one) => one.id() === pageId);
      if (row === undefined) continue;
      const document = toInstatusPage(row);
      const progress = toProgress(undefined, nothingTaken, this.toStep(1, false));
      await this.staging.save(importId, [
        { kind, externalId: pageId, state: ImportItemState.read, document },
        { kind: list, externalId: kind, state: ImportItemState.read, document: progress },
      ]);
      return;
    }
    const { source } = instatusApi;
    throw new SourceUnreadableException(source, SourceProblem.pageMissing, instatusPagesPath, 200);
  }

  /** Reads one list. One without an end stays behind when the page can do without it, and the rest of the import goes on. */
  private async readOrLeaveOut(run: IImportRun, list: IInstatusList): Promise<void> {
    try {
      await this.readList(run, list);
    } catch (error) {
      if (!list.isOptional || !isEndlessList(error)) throw error;
      await this.leaveOut(run.importId, list.kind);
    }
  }

  /** Reads one list from where it stands to its end. */
  private async readList(run: IImportRun, list: IInstatusList): Promise<void> {
    let components: PublicComponents | null = null;
    for (;;) {
      const item = await this.staging.find(run.importId, ImportItemKind.list, list.kind);
      if (item?.state === ImportItemState.read) return;
      // Afresh after every stop: one can have been hidden since.
      if (list.kind === ImportItemKind.component) {
        components ??= await this.parts.publicComponents.read(run);
      }
      await this.readPage(run, { ...list, components: components ?? new Map() }, item?.document);
    }
  }

  /** Forgets what was read of a list without an end, and notes that it stays behind. */
  private async leaveOut(importId: string, kind: ImportItemKind): Promise<void> {
    await this.staging.forgetLists(importId, [kind]);
    const document = { ...this.toStep(1, true), isEndless: true };
    await this.staging.save(importId, toListItems(kind, true, document));
  }

  /** Reads one page of a list, and writes its rows together with how far the list is now. */
  private async readPage(
    run: IImportRun,
    { components, isOptional, kind, name, version }: IListTurn,
    before: IImportListProgress | undefined,
  ): Promise<void> {
    const { client, importId, pageId } = run;
    const page = before?.nextPage ?? 1;
    const path = toInstatusListPath(`/${version}/${encodeURIComponent(pageId)}/${name}`, page);
    const answer = await client.read(path, before?.lastIds);
    const isRefused = isOptional && isRoleRefused(answer);
    const rows = isRefused ? [] : requireInstatusRows(path, answer);
    const { leftFacts, publicComponents, uptimes } = this.parts;
    // Before anything of the answer is staged: a draft never is.
    const shown = { components, ...(await this.listProven(run, kind, rows)) };
    const firstPosition = (page - 1) * instatusApi.pageSize + 1;
    const taking = takeInstatusRows(kind, rows, firstPosition, shown);
    const aligned = await publicComponents.alignNamed(importId, taking.items);
    const step = { ...this.toStep(page + 1, isRefused), ...toLastIds(answer) };
    // Only an empty page is surely the last one.
    const isLast = rows.length === 0;
    const latest = await this.compareComponents(run, kind, isLast ? components : null);
    await this.staging.save(
      importId,
      [
        ...(await uptimes.withStatusStart(importId, [...aligned, ...latest.items])),
        ...(await leftFacts.listKeptEvents(taking.hiddenIds)),
        ...toListItems(kind, isLast, toProgress(before, taking, step)),
      ],
      latest.removed,
    );
  }

  /** @returns the ids of the postmortems and of the maintenances that the public page shows, of a list that has any. */
  private async listProven(
    run: IImportRun,
    kind: ImportItemKind,
    rows: readonly InstatusRow[],
  ): Promise<Pick<IInstatusPublicThings, 'maintenanceIds' | 'postmortemIds'>> {
    const { incident, maintenance } = ImportItemKind;
    const { maintenances, postmortems } = this.parts;
    return {
      postmortemIds: await postmortems.listPublic(run, kind === incident ? rows : []),
      maintenanceIds: await maintenances.listPublic(run, kind === maintenance ? rows : []),
    };
  }

  /** Reads the public list once more at the end of the list of components. @returns what that changes; nothing for any other list. */
  private async compareComponents(
    run: IImportRun,
    kind: ImportItemKind,
    first: PublicComponents | null,
  ): Promise<ILatestComponents> {
    if (kind !== ImportItemKind.component || first === null) return { items: [], removed: [] };
    const { publicComponents } = this.parts;
    const latest = await publicComponents.read(run);
    return publicComponents.compareWithLatest(run.importId, first, latest);
  }

  /** @returns which page of a list comes next, and when this one was read. */
  private toStep(
    nextPage: number,
    isRefused: boolean,
  ): Pick<IImportListProgress, 'isRefused' | 'nextPage' | 'readAtMs'> {
    return { nextPage, isRefused, readAtMs: this.clock.now().getTime() };
  }
}

/** @returns how far a list is, as rows: that of the components has the groups too, which are of a kind of their own. */
function toListItems(
  kind: ImportItemKind,
  isLast: boolean,
  progress: IImportListProgress,
): IImportItem[] {
  const state = isLast ? ImportItemState.read : ImportItemState.waiting;
  const { isRefused, nextPage, readAtMs } = progress;
  const groups = { isRefused, nextPage, ...(readAtMs === undefined ? {} : { readAtMs }) };
  const { component, componentGroup, list } = ImportItemKind;
  return [
    { kind: list, externalId: kind, state, document: progress },
    ...(kind === component
      ? [{ kind: list, externalId: componentGroup, state, document: groups }]
      : []),
  ];
}
