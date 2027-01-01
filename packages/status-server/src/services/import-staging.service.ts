import {
  createStatusId,
  importKeptMs,
  type IStatusStatement,
  type IStatusStore,
} from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { IImportDocuments, IImportItem, IImportItemRow } from '../interfaces/i-import-item.js';
import type { IImportResult } from '../interfaces/i-import-run.js';
import { toImportSourceNote } from './import-source.function.js';
import { pause } from './pause.function.js';

/** The row that a caller has of the import itself. */
interface IImportIdRow {
  /** Whether its people were not read. */
  hasGap: 0 | 1;
  importId: string;
  state: ImportItemState;
  readAt: number;
  /** 1 when it was stopped while it was written: then it goes on, however old it is, unless a person wants it read afresh. */
  isWriting: number;
}

/** Up to which day the uptime of a component is among the rows. */
interface IUptimeRow {
  componentId: string;
  lastDay: string;
}

/**
 * Keeps what an import has read, and how far it is, in the database (F50, design part 3 §13).
 *
 * @remarks
 * What was read and how far that brings the import are written in one transaction, so after a stop nothing is asked twice and
 * nothing is left out. The rows hold people's addresses: they are deleted when the import ends, or together by the clean-up
 * seven days after it began.
 */
export class ImportStagingService {
  /**
   * @param store - holds the rows.
   * @param clock - the only source of now.
   * @param random - for the import's id.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
    private readonly random: IRandom,
  ) {}

  /**
   * Finds the import of a page that has begun, or begins one.
   *
   * @param pageId - the id of the page at its service.
   * @param source - the service.
   * @param finishedKeptMs - how old one may be of which everything is read; an older one is not used again, and 0 is for a person who
   *   wants everything read afresh. Hold the lease.
   * @returns the import's id.
   */
  async open(pageId: string, source: ImportSource, finishedKeptMs = importKeptMs): Promise<string> {
    const nowMs = this.clock.now().getTime();
    const [begun] = await this.store.reader.readAll<IImportIdRow>({
      sql: `SELECT importId, state, readAt,
    EXISTS (SELECT 1 FROM importItem AS other WHERE other.importId = importItem.importId AND other.kind = '${ImportItemKind.writing}') AS isWriting,
    EXISTS (SELECT 1 FROM importItem AS other WHERE other.importId = importItem.importId AND other.documentJson ->> 'gap' IS NOT NULL
      AND other.kind = '${ImportItemKind.list}') AS hasGap
  FROM importItem WHERE kind = ?1 AND externalId = ?2 AND readAt > ?3
  ORDER BY readAt DESC LIMIT 1`,
      values: [ImportItemKind.import, pageId, nowMs - importKeptMs],
    });
    if (begun !== undefined && isUsable(begun, nowMs, finishedKeptMs)) return begun.importId;
    // One that was stopped while it was written stays until the new one is done: it says what the page lacks meanwhile.
    if (begun?.isWriting === 0) await this.discard(begun.importId);
    const importId = createStatusId(this.random);
    await this.save(importId, [
      {
        kind: ImportItemKind.import,
        externalId: pageId,
        state: ImportItemState.waiting,
        document: { pageId, ...toImportSourceNote(source) },
      },
    ]);
    return importId;
  }

  /**
   * Writes rows, all or none.
   *
   * @param importId - the import.
   * @param items - the rows; one that is there already is written over.
   * @param replaced - the rows that these take the place of.
   */
  async save(
    importId: string,
    items: readonly IImportItem[],
    replaced: ReadonlyArray<Pick<IImportItem, 'kind' | 'externalId'>> = [],
  ): Promise<void> {
    const deletions = replaced.map(({ externalId, kind }) => ({
      sql: 'DELETE FROM importItem WHERE importId = ?1 AND kind = ?2 AND externalId = ?3',
      values: [importId, kind, externalId],
    }));
    await this.store.outsideWrites.write([...deletions, ...this.toInsertions(importId, items)]);
  }

  /**
   * Notes that everything of an import is read. The row keeps the time at which the import began, by which it ends.
   *
   * @param importId - the import.
   */
  async finish(importId: string): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'UPDATE importItem SET state = ?3 WHERE importId = ?1 AND kind = ?2',
        values: [importId, ImportItemKind.import, ImportItemState.read],
      },
    ]);
  }

  /**
   * Notes that something of a finished import is to be read after all. Until {@link finish} there is no preview of it, and nothing of it
   * can be written. An answer that was given before goes: it was not about what comes now.
   *
   * @param importId - the import.
   */
  async reopen(importId: string): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'UPDATE importItem SET state = ?3 WHERE importId = ?1 AND kind = ?2',
        values: [importId, ImportItemKind.import, ImportItemState.waiting],
      },
      {
        sql: 'DELETE FROM importItem WHERE importId = ?1 AND kind = ?2',
        values: [importId, ImportItemKind.choice],
      },
    ]);
  }

  /**
   * Deletes everything of an import, at its end or to read afresh.
   *
   * @param importId - the import.
   */
  async discard(importId: string): Promise<void> {
    await this.store.outsideWrites.write([
      { sql: 'DELETE FROM importItem WHERE importId = ?1', values: [importId] },
    ]);
  }

  /**
   * Deletes what a stopped reading had read too long ago, so that it is read again: whole lists, since any row of one can have changed.
   * A list of maintenances goes with that of the incidents, among which its rows are.
   *
   * @param importId - the import.
   * @param untilMs - what is as old as this, or older, goes.
   */
  async forgetOld(importId: string, untilMs: number): Promise<void> {
    const { dayUnderWay, incident, list, maintenance, openMaintenance, publicProof } =
      ImportItemKind;
    const { component, hiddenComponent, hiddenEvent, unprovenMaintenance, unusableId } =
      ImportItemKind;
    const oldLists = `SELECT externalId FROM importItem WHERE importId = ?1 AND kind = '${list}' AND readAt <= ?2`;
    await this.store.outsideWrites.write([
      {
        sql: `DELETE FROM importItem WHERE importId = ?1 AND (kind IN (${oldLists})
    OR kind = '${unusableId}' AND documentJson ->> 'kind' IN (${oldLists})
    OR kind IN ('${openMaintenance}', '${publicProof}', '${unprovenMaintenance}', '${hiddenEvent}') AND '${incident}' IN (${oldLists})
    OR kind = '${list}' AND externalId = '${maintenance}' AND '${incident}' IN (${oldLists})
    OR kind IN ('${dayUnderWay}', '${hiddenComponent}') AND '${component}' IN (${oldLists}))`,
        values: [importId, untilMs],
      },
      {
        sql: `DELETE FROM importItem WHERE importId = ?1 AND kind = '${list}' AND readAt <= ?2`,
        values: [importId, untilMs],
      },
    ]);
  }

  /**
   * Deletes some lists with how far they were read, so that they are read from their beginning.
   *
   * @param importId - the import.
   * @param kinds - what is in them.
   */
  async forgetLists(importId: string, kinds: readonly ImportItemKind[]): Promise<void> {
    const values = [importId, JSON.stringify(kinds)];
    await this.store.outsideWrites.write([
      {
        sql: 'DELETE FROM importItem WHERE importId = ?1 AND kind IN (SELECT value FROM json_each(?2))',
        values,
      },
      {
        sql: `DELETE FROM importItem WHERE importId = ?1 AND kind = '${ImportItemKind.list}' AND externalId IN (SELECT value FROM json_each(?2))`,
        values,
      },
    ]);
  }

  /**
   * Finds the components whose uptime was read, or is being read, up to a day, and forgets that of the others up to another one.
   *
   * @param importId - the import.
   * @param componentIds - the components.
   * @param lastDay - the last day that is over, `YYYY-MM-DD`.
   * @returns the ids of those of which nothing has to be asked anew.
   */
  async keepUptimes(
    importId: string,
    componentIds: readonly string[],
    lastDay: string,
  ): Promise<ReadonlySet<string>> {
    const rows = await this.store.reader.readAll<IUptimeRow>({
      sql: `SELECT documentJson ->> 'componentId' AS componentId, MAX(documentJson ->> 'lastDay') AS lastDay FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND documentJson ->> 'componentId' IN (SELECT value FROM json_each(?3)) GROUP BY componentId`,
      values: [importId, ImportItemKind.uptime, JSON.stringify(componentIds)],
    });
    const oldIds = rows.filter((row) => row.lastDay !== lastDay).map((row) => row.componentId);
    if (oldIds.length > 0) {
      await this.store.outsideWrites.write([
        {
          sql: `DELETE FROM importItem WHERE importId = ?1 AND kind = ?2
  AND documentJson ->> 'componentId' IN (SELECT value FROM json_each(?3))`,
          values: [importId, ImportItemKind.uptime, JSON.stringify(oldIds)],
        },
      ]);
    }
    return new Set(
      rows.filter((row) => row.lastDay === lastDay).map(({ componentId }) => componentId),
    );
  }

  /**
   * Writes the uptime of some components in the place of what is there of them.
   *
   * @param importId - the import.
   * @param componentIds - the components.
   * @param items - all their days.
   */
  async replaceUptimes(
    importId: string,
    componentIds: readonly string[],
    items: ReadonlyArray<IImportItem<ImportItemKind.uptime | ImportItemKind.dayUnderWay>>,
  ): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: `DELETE FROM importItem WHERE importId = ?1 AND kind IN ('${ImportItemKind.uptime}', '${ImportItemKind.dayUnderWay}')
  AND documentJson ->> 'componentId' IN (SELECT value FROM json_each(?2))`,
        values: [importId, JSON.stringify(componentIds)],
      },
      ...this.toInsertions(importId, items),
    ]);
  }

  /**
   * Deletes every other import: **once the incidents of one are here, it is the only one that counts.** What an earlier one lacks is
   * neither told nor waited for any more, and no later try of it is taken for the same.
   *
   * @param importId - the import that stays.
   * @param note - its note, which says what the others have left. It is written in the same transaction, so that after a stop this is
   *   neither lost nor told twice.
   */
  async endOthers(importId: string, note: IImportItem<ImportItemKind.writing>): Promise<void> {
    await this.store.outsideWrites.write([
      ...this.toInsertions(importId, [note]),
      { sql: 'DELETE FROM importItem WHERE importId <> ?1', values: [importId] },
    ]);
  }

  /**
   * Deletes what was read, and keeps what the import did in its place. That holds no address, and goes after seven days too.
   *
   * @param importId - the import, which has ended the others.
   * @param pageId - the id of the page at its service.
   * @param result - what it did.
   */
  async complete(importId: string, pageId: string, result: IImportResult): Promise<void> {
    const { result: kind } = ImportItemKind;
    await this.store.outsideWrites.write([
      { sql: 'DELETE FROM importItem WHERE importId = ?1', values: [importId] },
      {
        sql: `INSERT INTO importItem (importId, kind, externalId, documentJson, state, readAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
        values: [
          ...[importId, kind, pageId, JSON.stringify(result), ImportItemState.read],
          this.clock.now().getTime(),
        ],
      },
    ]);
  }

  /**
   * Reads one row.
   *
   * @param importId - the import.
   * @param kind - what the row is.
   * @param externalId - its id.
   * @returns the row; `null` when there is none.
   */
  async find<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
    externalId: string,
  ): Promise<IImportItem<TKind> | null> {
    const [item] = await this.select(kind, {
      sql: 'importId = ?1 AND kind = ?2 AND externalId = ?3 LIMIT 1',
      values: [importId, kind, externalId],
    });
    return item ?? null;
  }

  /**
   * Counts which of some rows are there already.
   *
   * @param importId - the import.
   * @param kind - what the rows are.
   * @param externalIds - their ids, a hundred or so.
   * @returns how many are.
   */
  async countKnown(
    importId: string,
    kind: ImportItemKind,
    externalIds: readonly string[],
  ): Promise<number> {
    const rows = await this.store.reader.readAll<object>({
      sql: `SELECT 1 FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND externalId IN (SELECT value FROM json_each(?3))`,
      values: [importId, kind, JSON.stringify(externalIds)],
    });
    return rows.length;
  }

  /**
   * Reads the row of the newest import that has it.
   *
   * @param kind - what the row is.
   * @param externalId - its id.
   * @returns the row; `null` when no import has it.
   */
  async findNewest<TKind extends ImportItemKind>(
    kind: TKind,
    externalId: string,
  ): Promise<IImportItem<TKind> | null> {
    const [item] = await this.select(kind, {
      sql: 'kind = ?1 AND externalId = ?2 ORDER BY readAt DESC LIMIT 1',
      values: [kind, externalId],
    });
    return item ?? null;
  }

  /**
   * Finds a row about which something must still be asked.
   *
   * @param importId - the import.
   * @param kind - what the row is.
   * @returns the first by its id; `null` when none is left.
   */
  async findWaiting<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
  ): Promise<IImportItem<TKind> | null> {
    const [item] = await this.select(kind, {
      sql: 'importId = ?1 AND kind = ?2 AND state = ?3 ORDER BY externalId LIMIT 1',
      values: [importId, kind, ImportItemState.waiting],
    });
    return item ?? null;
  }

  /**
   * Reads the rows of a kind in batches, so that no list is ever in memory as a whole.
   *
   * @param importId - the import.
   * @param kind - what the rows are.
   * @param after - the id of the last row of the batch before; `''` for the first batch.
   * @param maxCount - the most rows to read.
   * @returns the rows, by their ids; none when there are no more.
   */
  list<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
    after: string,
    maxCount: number,
  ): Promise<Array<IImportItem<TKind>>> {
    return this.select(kind, {
      sql: 'importId = ?1 AND kind = ?2 AND externalId > ?3 ORDER BY externalId LIMIT ?4',
      values: [importId, kind, after, maxCount],
    });
  }

  /**
   * Goes through all rows of a kind, batch after batch.
   *
   * @remarks
   * Between two batches whatever else waits gets its turn. The database of Node answers at once, so years of history would else
   * keep every request waiting until they are written.
   *
   * @param importId - the import.
   * @param kind - what the rows are.
   * @param size - the most rows of a batch.
   * @param beforeBatch - is called before each batch is given; it can prevent that by rejecting.
   */
  async *readBatches<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
    size: number,
    beforeBatch?: () => Promise<void>,
  ): AsyncGenerator<Array<IImportItem<TKind>>> {
    let batch = await this.list(importId, kind, '', size);
    while (batch.length > 0) {
      await beforeBatch?.();
      yield batch;
      await pause(0, new AbortController().signal);
      batch = await this.list(importId, kind, batch.at(-1)?.externalId ?? '', size);
    }
  }

  /** @returns the statements that write rows, over those that are there. */
  private toInsertions(importId: string, items: readonly IImportItem[]): IStatusStatement[] {
    const readAt = this.clock.now().getTime();
    return items.map(({ kind, externalId, document, state }) => ({
      sql: `INSERT INTO importItem (importId, kind, externalId, documentJson, state, readAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  ON CONFLICT (importId, kind, externalId) DO UPDATE SET documentJson = excluded.documentJson, state = excluded.state,
    readAt = excluded.readAt`,
      values: [importId, kind, externalId, JSON.stringify(document), state, readAt],
    }));
  }

  /** Reads rows of one kind; the statement is what comes after `WHERE`. */
  private async select<TKind extends ImportItemKind>(
    kind: TKind,
    { sql, values }: IStatusStatement,
  ): Promise<Array<IImportItem<TKind>>> {
    const rows = await this.store.reader.readAll<IImportItemRow>({
      sql: `SELECT externalId, state, documentJson FROM importItem WHERE ${sql}`,
      values,
    });
    return rows.map(({ documentJson, externalId, state }) => ({
      kind,
      externalId,
      state,
      document: JSON.parse(documentJson) as IImportDocuments[TKind],
    }));
  }
}

/** @returns whether an import that has begun goes on: unless everything of it is read, and too long ago for whoever asks. */
function isUsable(
  { hasGap, isWriting, readAt, state }: IImportIdRow,
  nowMs: number,
  finishedKeptMs: number,
): boolean {
  // What its report says of people who were not read was noted with its first row. Another key may read them.
  if (isWriting === 1) return finishedKeptMs > 0 && hasGap === 0;
  return state !== ImportItemState.read || readAt > nowMs - finishedKeptMs;
}
