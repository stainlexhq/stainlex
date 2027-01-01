import type { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { hashBytes } from './hash-bytes.function.js';

/** What an import wrote of one row. */
interface IWrittenRow {
  externalId: string;
  writtenHash: string;
}

/**
 * Knows what the last import wrote (F50, design part 3 §13; appendix §A, table `importedRow`): of each row a hash of its content.
 *
 * @remarks
 * A time would not do: assigning a check to a component, or a step that the clock takes, moves it too.
 */
export class ImportedRowService {
  /**
   * Hashes the content of a row.
   *
   * @param content - the content. An address must not be in it: whoever guesses one could find it by its hash.
   * @returns the hash.
   */
  hash(content: string): Promise<string> {
    return hashBytes(new TextEncoder().encode(content));
  }

  /**
   * Reads what was written of some rows.
   *
   * @param reader - reads the table.
   * @param kind - what the rows are.
   * @param ids - their ids in the old page.
   * @returns the hash of each that an import wrote, by its id.
   */
  async readHashes(
    reader: IStatusReader,
    kind: ImportedRowKind,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await reader.readAll<IWrittenRow>({
      sql: `SELECT externalId, writtenHash FROM importedRow
  WHERE kind = ?1 AND externalId IN (SELECT value FROM json_each(?2))`,
      values: [kind, JSON.stringify(ids)],
    });
    return new Map(rows.map(({ externalId, writtenHash }) => [externalId, writtenHash]));
  }

  /**
   * Makes the statement that notes what is written.
   *
   * @param kind - what the rows are.
   * @param hashes - the hash of each row, by its id in the old page.
   * @param atMs - the time of the write.
   * @param isWritten - whether the rows are written with it. Of one that is as it comes only the hash is noted, and the time of its last
   *   write stays.
   * @returns the statement; none without rows.
   */
  toNotes(
    kind: ImportedRowKind,
    hashes: ReadonlyMap<string, string>,
    atMs: number,
    isWritten = true,
  ): IStatusStatement[] {
    if (hashes.size === 0) return [];
    const rows = [...hashes].map(([externalId, writtenHash]) => ({ externalId, writtenHash }));
    return [
      {
        sql: `INSERT INTO importedRow (kind, externalId, writtenHash, at)
  SELECT ?1, value ->> 'externalId', value ->> 'writtenHash', ?3 FROM json_each(?2) WHERE TRUE
  ON CONFLICT (kind, externalId) DO UPDATE SET writtenHash = excluded.writtenHash${isWritten ? ', at = excluded.at' : ''}`,
        values: [kind, JSON.stringify(rows), atMs],
      },
    ];
  }
}
