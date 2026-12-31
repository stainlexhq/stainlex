import type { IClock } from '@stainlex/writer-kit';

import { instatusApi } from '../constants/instatus-api.constant.js';
import { toInstatusPeoplePath } from '../constants/instatus-people.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { PeopleGap } from '../enums/people-gap.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem, IImportListProgress } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { ISourceAnswer } from '../interfaces/i-source-api-client-parts.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';
import type { ImportMissingService } from './import-missing.service.js';
import type { ImportStagingService } from './import-staging.service.js';
import { readInstatusSubscriber, toStagedInstatusPeople } from './instatus-person.function.js';
import { isRoleRefused } from './instatus-answer.function.js';
import { requireRows } from './source-answer.function.js';

const { activeSubscriber, recountedSubscriber } = ImportItemKind;
const { pageSize, source } = instatusApi;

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
 * - **So is an Instatus that fails for them again and again.** When it does not answer at all, the reading stops as always.
 * - **So is a list that is not as the reference says,** in any row of it: nobody is guessed, and nothing of the row is kept or told.
 */
export class InstatusPeopleReader {
  /**
   * @param staging - keeps what was read.
   * @param missing - knows whether the list has to be read twice.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly staging: Pick<
      ImportStagingService,
      'countKnown' | 'find' | 'forgetLists' | 'save'
    >,
    private readonly missing: Pick<ImportMissingService, 'isAnybodyMissing'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Finds out, with one row, whether the key may read the people, and notes it when it may not. One that was refused before is asked
   * for again, since the key may be another one now.
   *
   * @param run - the import, the page, and the client that asks.
   * @throws {SourceUnreadableException} when Instatus does not answer, or the key is refused as a whole.
   */
  askAccess(run: IImportRun): Promise<void> {
    return this.orNoteGap(run, () => this.askFirst(run));
  }

  /**
   * Reads everybody who is not read yet, and reads the list once more when somebody of an earlier import is missing in it.
   *
   * @param run - the import, the page, and the client that asks.
   * @throws {SourceUnreadableException} when Instatus cannot be read. What was read stays.
   */
  read(run: IImportRun): Promise<void> {
    return this.orNoteGap(run, () => this.readTwice(run));
  }

  /** Does something, and notes why there is no list when that fails for the people alone. The rest of the import goes on. */
  private async orNoteGap({ importId }: IImportRun, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      const gap = findGap(error);
      if (gap === null) throw error;
      await this.noteGap(importId, gap);
    }
  }

  private async askFirst(run: IImportRun): Promise<void> {
    const { client, importId, pageId } = run;
    const progress = await this.staging.find(importId, ImportItemKind.list, activeSubscriber);
    const isRefused = progress?.document.isRefused === true;
    if (progress?.state === ImportItemState.read && !isRefused) return;
    const path = toInstatusPeoplePath(pageId, 1, 1);
    const answer = await client.read(path);
    if (isRoleRefused(answer)) return void (await this.noteGap(importId, PeopleGap.refused));
    this.requirePage(path, answer);
    if (isRefused) await this.staging.forgetLists(importId, [activeSubscriber]);
  }

  private async readTwice(run: IImportRun): Promise<void> {
    const { importId } = run;
    const progress = await this.staging.find(importId, ImportItemKind.list, activeSubscriber);
    // A second reading that is older than the first one says nothing about it.
    if (progress === null) await this.staging.forgetLists(importId, [recountedSubscriber]);
    if (!(await this.readList(run, activeSubscriber))) return;
    if (await this.missing.isAnybodyMissing(importId)) {
      await this.readList(run, recountedSubscriber);
    }
  }

  /** Reads the list from where it stands to its end. @returns whether it can be read. */
  private async readList(run: IImportRun, kind: PeopleKind): Promise<boolean> {
    const { importId } = run;
    let lastIds = '';
    for (;;) {
      const progress = await this.staging.find(importId, ImportItemKind.list, kind);
      if (progress?.state === ImportItemState.read) return !progress.document.isRefused;
      const page = findNextPage(progress);
      const path = toInstatusPeoplePath(run.pageId, page, pageSize);
      const answer = await run.client.read(path);
      if (isRoleRefused(answer)) return this.noteGap(importId, PeopleGap.refused);
      const { ids, people } = this.requirePage(path, answer);
      const isLast = ids.length === 0;
      // The same people again and again: it does not know the number of the page, and would never end.
      if (!isLast && ids.join() === lastIds) refuseAnswer(path, answer);
      lastIds = ids.join();
      const isUnsteady = await this.isAnyTwice(importId, kind, people);
      await this.staging.save(importId, [
        ...people.map((document) => toItem(kind, document)),
        toProgress(
          kind,
          { nextPage: page + 1, isRefused: false, isUnsteady: isUnsteady || wasUnsteady(progress) },
          isLast,
        ),
      ]);
    }
  }

  /** @returns whether somebody of a page stands in it twice, or was in an earlier one: then somebody else is in none. */
  private async isAnyTwice(
    importId: string,
    kind: PeopleKind,
    people: readonly StagedSubscriber[],
  ): Promise<boolean> {
    const ids = new Set(people.map(({ id }) => id));
    if (ids.size < people.length) return true;
    return (await this.staging.countKnown(importId, kind, [...ids])) > 0;
  }

  /** Forgets who was read, and notes why there is no list. @returns `false`: it cannot be read. */
  private async noteGap(importId: string, gap: PeopleGap): Promise<false> {
    await this.staging.forgetLists(importId, [activeSubscriber, recountedSubscriber]);
    await this.staging.save(importId, [
      {
        ...{ kind: ImportItemKind.list, externalId: activeSubscriber },
        ...{ state: ImportItemState.read, document: { nextPage: 1, isRefused: true, gap } },
      },
    ]);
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

/** @returns why there are no people when a failure is about them alone; `null` for any other. */
function findGap(error: unknown): PeopleGap | null {
  if (!(error instanceof SourceUnreadableException)) return null;
  if (error.problem === SourceProblem.answerUnknown) return PeopleGap.unexpected;
  return error.problem === SourceProblem.noAnswer && error.status >= 500 ? PeopleGap.failing : null;
}

/** @returns whether somebody stood in the list twice before. */
function wasUnsteady(progress: IImportItem<ImportItemKind.list> | null): boolean {
  return progress?.document.isUnsteady === true;
}

/** @returns the page of the list to ask for next. */
function findNextPage(progress: IImportItem<ImportItemKind.list> | null): number {
  return progress === null ? 1 : progress.document.nextPage;
}

/** Throws for an answer that nobody here can read. */
function refuseAnswer(path: string, { status }: ISourceAnswer): never {
  throw new SourceUnreadableException(source, SourceProblem.answerUnknown, path, status);
}

function toItem(kind: PeopleKind, document: StagedSubscriber): IImportItem {
  return { kind, externalId: document.id, state: ImportItemState.read, document };
}

/** @returns how far a reading of the list is, as a row. */
function toProgress(kind: PeopleKind, document: IImportListProgress, isRead: boolean): IImportItem {
  return {
    ...{ kind: ImportItemKind.list, externalId: kind, document },
    state: isRead ? ImportItemState.read : ImportItemState.waiting,
  };
}
