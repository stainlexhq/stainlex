import type { IClock } from '@stainlex/writer-kit';

import { instatusPeople, toInstatusPeoplePath } from '../constants/instatus-people.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { ISourceAnswer } from '../interfaces/i-source-api-client-parts.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';
import type { ImportMissingService } from './import-missing.service.js';
import type { ImportStagingService } from './import-staging.service.js';
import { readInstatusSubscriber, toStagedInstatusPeople } from './instatus-person.function.js';
import { requireRows } from './source-answer.function.js';

const { activeSubscriber, recountedSubscriber } = ImportItemKind;
const { pageSize, refusalCode, source } = instatusPeople;

/** The list, by the reading it is from. */
type PeopleKind = typeof activeSubscriber | typeof recountedSubscriber;

/** One page of the list. */
interface IPeoplePage {
  /** The ids of its rows, those of people who are not told there too. */
  ids: readonly string[];
  people: readonly StagedSubscriber[];
}

/**
 * Reads the people of an Instatus page into the staging table (F50, the import from Instatus §5 and task 1909). The reader of the
 * account calls {@link askAccess} before anything that takes long, and {@link read} after everything else.
 *
 * @remarks
 * - **A key that may not read them is a refusal and no empty list.** The rest comes over without them.
 * - **A row that is not as the reference says stops the reading.** The error names what was asked for, and nobody.
 */
export class InstatusPeopleReader {
  /**
   * @param staging - keeps what was read.
   * @param missing - knows whether the list has to be read twice.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly staging: Pick<ImportStagingService, 'find' | 'forgetLists' | 'save'>,
    private readonly missing: Pick<ImportMissingService, 'isAnybodyMissing'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Finds out, with one row, whether the key may read the people, and notes it when it may not. One that was refused before is asked
   * for again, since the key may be another one now.
   *
   * @param run - the import, the page, and the client that asks.
   * @throws {SourceUnreadableException} when the answer is neither a refusal nor a list that can be read.
   */
  async askAccess(run: IImportRun): Promise<void> {
    const { client, importId, pageId } = run;
    const progress = await this.staging.find(importId, ImportItemKind.list, activeSubscriber);
    const isRefused = progress?.document.isRefused === true;
    if (progress?.state === ImportItemState.read && !isRefused) return;
    const path = toInstatusPeoplePath(pageId, 1, 1);
    const answer = await client.read(path);
    if (isPeopleRefusal(answer)) return void (await this.noteRefusal(importId));
    this.requirePage(path, answer);
    if (isRefused) await this.staging.forgetLists(importId, [activeSubscriber]);
  }

  /**
   * Reads everybody who is not read yet, and reads the list once more when somebody of an earlier import is missing in it.
   *
   * @param run - the import, the page, and the client that asks.
   * @throws {SourceUnreadableException} when Instatus cannot be read. What was read stays.
   */
  async read(run: IImportRun): Promise<void> {
    const { importId } = run;
    const progress = await this.staging.find(importId, ImportItemKind.list, activeSubscriber);
    // A second reading that is older than the first one says nothing about it.
    if (progress === null) await this.staging.forgetLists(importId, [recountedSubscriber]);
    if (!(await this.readList(run, activeSubscriber))) return;
    if (await this.missing.isAnybodyMissing(importId)) {
      await this.readList(run, recountedSubscriber);
    }
  }

  /** Reads the list from where it stands to its end. @returns whether the key may read it. */
  private async readList(run: IImportRun, kind: PeopleKind): Promise<boolean> {
    const { importId } = run;
    let lastIds = '';
    for (;;) {
      const progress = await this.staging.find(importId, ImportItemKind.list, kind);
      if (progress?.state === ImportItemState.read) return !progress.document.isRefused;
      const page = findNextPage(progress);
      const path = toInstatusPeoplePath(run.pageId, page, pageSize);
      const answer = await run.client.read(path);
      if (isPeopleRefusal(answer)) return this.noteRefusal(importId);
      const { ids, people } = this.requirePage(path, answer);
      const isLast = ids.length === 0;
      // The same people again and again: it does not know the number of the page, and would never end.
      if (!isLast && ids.join() === lastIds) refuseAnswer(path, answer);
      lastIds = ids.join();
      await this.staging.save(importId, [
        ...people.map((document) => toItem(kind, document)),
        toProgress(kind, page + 1, isLast),
      ]);
    }
  }

  /** Forgets who was read, and notes that the key may not read them. @returns `false`: it may not. */
  private async noteRefusal(importId: string): Promise<false> {
    await this.staging.forgetLists(importId, [activeSubscriber, recountedSubscriber]);
    await this.staging.save(importId, [toProgress(activeSubscriber, 1, true, true)]);
    return false;
  }

  /** @returns the people of an answer; throws when any row is not as the reference says. */
  private requirePage(path: string, answer: ISourceAnswer): IPeoplePage {
    const readAt = this.clock.now().toISOString();
    const rows = requireRows(source, path, answer);
    return {
      ids: rows.map(({ id }) => id),
      people: rows.flatMap((row) => {
        const person = readInstatusSubscriber(row) ?? refuseAnswer(path, answer);
        return toStagedInstatusPeople(person, readAt);
      }),
    };
  }
}

/** @returns the page of the list to ask for next. */
function findNextPage(progress: IImportItem<ImportItemKind.list> | null): number {
  return progress === null ? 1 : progress.document.nextPage;
}

/** Throws for an answer that nobody here can read. */
function refuseAnswer(path: string, { status }: ISourceAnswer): never {
  throw new SourceUnreadableException(source, SourceProblem.answerUnknown, path, status);
}

/** @returns whether an answer says that the role of the key may not read the people. */
function isPeopleRefusal({ document, status }: ISourceAnswer): boolean {
  if (status !== 403 || typeof document !== 'object' || document === null) return false;
  const error = 'error' in document ? document.error : null;
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === refusalCode
  );
}

function toItem(kind: PeopleKind, document: StagedSubscriber): IImportItem {
  return { kind, externalId: document.id, state: ImportItemState.read, document };
}

/** @returns how far a reading of the list is, as a row. */
function toProgress(
  kind: PeopleKind,
  nextPage: number,
  isRead: boolean,
  isRefused = false,
): IImportItem {
  return {
    ...{ kind: ImportItemKind.list, externalId: kind, document: { nextPage, isRefused } },
    state: isRead ? ImportItemState.read : ImportItemState.waiting,
  };
}
