import {
  createStatusId,
  importKeptMs,
  type IStatusStatement,
  type IStatusStore,
} from '@stainlex/status';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportDocuments, IImportItem, IImportItemRow } from '../interfaces/i-import-item.js';
import type { IImportResult } from '../interfaces/i-import-run.js';
import { pause } from './pause.function.js';

/** The row that a caller has of the import itself. */
interface IImportIdRow {
  importId: string;
  state: ImportItemState;
  readAt: number;
  /** 1 when it was stopped while it was written: then it goes on, however old it is. */
  isWriting: number;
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
   * @param pageId - the id of the page in Statuspage.
   * @param finishedKeptMs - how old one may be of which everything is read; an older one is deleted. Hold the lease.
   * @returns the import's id.
   */
  async open(pageId: string, finishedKeptMs = importKeptMs): Promise<string> {
    const nowMs = this.clock.now().getTime();
    const [begun] = await this.store.reader.readAll<IImportIdRow>({
      sql: `SELECT importId, state, readAt,
    EXISTS (SELECT 1 FROM importItem AS other WHERE other.importId = importItem.importId AND other.kind = '${ImportItemKind.writing}') AS isWriting
  FROM importItem WHERE kind = ?1 AND externalId = ?2 AND readAt > ?3
  ORDER BY readAt DESC LIMIT 1`,
      values: [ImportItemKind.import, pageId, nowMs - importKeptMs],
    });
    const isTooOld =
      begun?.state === ImportItemState.read &&
      begun.isWriting === 0 &&
      begun.readAt <= nowMs - finishedKeptMs;
    if (begun !== undefined && !isTooOld) return begun.importId;
    if (begun !== undefined) await this.discard(begun.importId);
    const importId = createStatusId(this.random);
    await this.save(importId, [
      {
        kind: ImportItemKind.import,
        externalId: pageId,
        state: ImportItemState.waiting,
        document: { pageId },
      },
    ]);
    return importId;
  }

  /**
   * Writes rows, all or none.
   *
   * @param importId - the import.
   * @param items - the rows; one that is there already is written over.
   * @param replaced - a row that these take the place of.
   */
  async save(
    importId: string,
    items: readonly IImportItem[],
    replaced?: Pick<IImportItem, 'kind' | 'externalId'>,
  ): Promise<void> {
    const readAt = this.clock.now().getTime();
    const deletion: IStatusStatement[] =
      replaced === undefined
        ? []
        : [
            {
              sql: 'DELETE FROM importItem WHERE importId = ?1 AND kind = ?2 AND externalId = ?3',
              values: [importId, replaced.kind, replaced.externalId],
            },
          ];
    const insertions = items.map(({ kind, externalId, document, state }) => ({
      sql: `INSERT INTO importItem (importId, kind, externalId, documentJson, state, readAt) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
  ON CONFLICT (importId, kind, externalId) DO UPDATE SET documentJson = excluded.documentJson, state = excluded.state,
    readAt = excluded.readAt`,
      values: [importId, kind, externalId, JSON.stringify(document), state, readAt],
    }));
    await this.store.outsideWrites.write([...deletion, ...insertions]);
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
   * Gives a sign that an import which was stopped goes on, so that the page is not published before it did.
   *
   * @param importId - the import.
   */
  async touchWriting(importId: string): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'UPDATE importItem SET readAt = ?3 WHERE importId = ?1 AND kind = ?2',
        values: [importId, ImportItemKind.writing, this.clock.now().getTime()],
      },
    ]);
  }

  /**
   * Deletes everything of an import, and keeps what it did in its place. That holds no address, and goes after seven days too.
   *
   * @param importId - the import.
   * @param pageId - the id of the page in Statuspage.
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
   */
  async *readBatches<TKind extends ImportItemKind>(
    importId: string,
    kind: TKind,
    size: number,
  ): AsyncGenerator<Array<IImportItem<TKind>>> {
    let batch = await this.list(importId, kind, '', size);
    while (batch.length > 0) {
      yield batch;
      await pause(0, new AbortController().signal);
      batch = await this.list(importId, kind, batch.at(-1)?.externalId ?? '', size);
    }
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
