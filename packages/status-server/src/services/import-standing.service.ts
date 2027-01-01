import { type IStatusReader, LeaseName } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportStage } from '../enums/import-stage.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
import type {
  IImportListReading,
  IImportProgress,
  IImportResult,
  IImportStanding,
  IImportWritingNote,
} from '../interfaces/i-import-run.js';
import type { IImportSourceNote } from '../interfaces/i-import-source-note.js';
import { readImportSource } from './import-source.function.js';

/** The newest import. */
interface IStandingRow {
  importId: string;
  kind: ImportItemKind;
  state: ImportItemState;
  readAt: number;
  documentJson: string;
  /** What is noted while it is written. */
  noteJson: string | null;
}

/** How many rows of a kind there are in a state. */
interface ICountRow {
  kind: ImportItemKind;
  state: ImportItemState;
  count: number;
}

/** How far a list is. */
interface IListRow {
  kind: ImportItemKind;
  state: ImportItemState;
  /** Of the people of Instatus: why there is nothing of the list. */
  gap: PeopleGap | null;
}

const uptimeKinds: readonly ImportItemKind[] = [ImportItemKind.uptime, ImportItemKind.dayUnderWay];

/**
 * Says how far the newest import is, whoever makes it: this server, the command, or a server that has stopped (F50, task 1808). It only
 * reads.
 */
export class ImportStandingService {
  /**
   * @param reader - reads the staging table.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly clock: IClock,
  ) {}

  /** @returns the newest import. */
  async find(): Promise<IImportStanding> {
    const [[row], leases] = await Promise.all([
      this.reader.readAll<IStandingRow>({
        sql: `SELECT importId, kind, state, readAt, documentJson, (SELECT documentJson FROM importItem AS note
    WHERE note.importId = importItem.importId AND note.kind = '${ImportItemKind.writing}') AS noteJson
  FROM importItem WHERE kind IN ('${ImportItemKind.import}', '${ImportItemKind.result}') ORDER BY readAt DESC, importId LIMIT 1`,
        values: [],
      }),
      this.reader.readAll({
        sql: 'SELECT 1 FROM lease WHERE id = ?1 AND expiresAt > ?2',
        values: [LeaseName.import, this.clock.now().getTime()],
      }),
    ]);
    if (row === undefined) {
      return {
        ...{ stage: ImportStage.none, importId: '', source: readImportSource({}) },
        ...{ atMs: 0, isAtWork: false },
        ...{ note: null, result: null },
      };
    }
    const { documentJson, importId, noteJson, readAt: atMs } = row;
    const stage = resolveStage(row);
    return {
      ...{ stage, importId, atMs, isAtWork: leases.length > 0 },
      source: readImportSource(JSON.parse(documentJson) as IImportSourceNote),
      note: noteJson === null ? null : (JSON.parse(noteJson) as IImportWritingNote),
      result: stage === ImportStage.done ? (JSON.parse(documentJson) as IImportResult) : null,
    };
  }

  /**
   * Counts what is read of an account by now.
   *
   * @param importId - the import.
   * @returns how far it is.
   */
  async readProgress(importId: string): Promise<IImportProgress> {
    const [counts, lists] = await Promise.all([
      this.reader.readAll<ICountRow>({
        sql: 'SELECT kind, state, COUNT(*) AS count FROM importItem WHERE importId = ?1 GROUP BY kind, state',
        values: [importId],
      }),
      this.reader.readAll<IListRow>({
        sql: "SELECT externalId AS kind, state, documentJson ->> 'gap' AS gap FROM importItem WHERE importId = ?1 AND kind = ?2",
        values: [importId, ImportItemKind.list],
      }),
    ]);
    const sum = (isWanted: (row: ICountRow) => boolean): number =>
      counts.filter(isWanted).reduce((all, { count }) => all + count, 0);
    const readings = lists.map(({ kind, state }): [string, IImportListReading] => [
      kind,
      { isRead: state === ImportItemState.read, count: sum((row) => row.kind === kind) },
    ]);
    const { read, waiting } = ImportItemState;
    return {
      lists: new Map(readings),
      peopleGap: lists.find(({ gap }) => gap !== null)?.gap ?? null,
      askedCount: sum(({ kind, state }) => uptimeKinds.includes(kind) && state === read),
      waitingCount: sum(({ kind, state }) => uptimeKinds.includes(kind) && state === waiting),
    };
  }
}

/** @returns how far an import is by its row. */
function resolveStage({ kind, noteJson, state }: IStandingRow): ImportStage {
  if (kind === ImportItemKind.result) return ImportStage.done;
  if (noteJson !== null) return ImportStage.writing;
  return state === ImportItemState.read ? ImportStage.read : ImportStage.reading;
}
