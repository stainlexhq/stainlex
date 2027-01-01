import type { IStatusReader } from '@stainlex/status';

import { importSourceNames } from '../constants/import-source-names.constant.js';
import { joinWords } from '../constants/import-report-words.constant.js';
import { importLeftoverWords as words } from '../constants/import-problem-words.constant.js';
import { hasUpdatesSql } from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportLeftover, IImportWritingNote } from '../interfaces/i-import-run.js';
import type { IImportProblem } from '../interfaces/i-import-writing.js';
import type { ImportChangeService } from './import-change.service.js';
import { describeNames } from './import-lines.function.js';
import { readImportSource } from './import-source.function.js';

/** An import that was stopped while it was written. */
interface IStoppedRow {
  /** The id of the page at its service. */
  sourcePageId: string;
  noteJson: string;
  /** How many of its incidents and maintenances are not here. */
  missingCount: number;
}

/**
 * Finds out what stopped imports of other pages have left here (F50, task 1910).
 *
 * @remarks
 * An import notes it when it ends the others, since their rows go then, and tells it when it is done. When it is stopped in between, the
 * one that ends it takes over what it has noted.
 */
export class ImportLeftoverService {
  /**
   * @param reader - reads the staging table.
   * @param changes - knows what imports have written, and what of it is here.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly changes: Pick<
      ImportChangeService,
      'describeRemaining' | 'listKnownRows' | 'listRemaining'
    >,
  ) {}

  /**
   * Finds what the imports have left that are about to end, and what those had noted of earlier ones.
   *
   * @param sourcePageId - the page of the import that ends them: an earlier import of that one is the same again.
   * @param noted - what this import has noted already.
   * @returns all of it, one for each page. It can name the page of this import too, for one that ends this one.
   */
  async find(
    sourcePageId: string,
    noted: readonly IImportLeftover[],
  ): Promise<readonly IImportLeftover[]> {
    const stopped = await this.reader.readAll<IStoppedRow>({
      sql: `SELECT externalId AS sourcePageId, documentJson AS noteJson, (SELECT COUNT(*) FROM importItem
    WHERE importId = note.importId AND kind = '${ImportItemKind.incident}' AND ${hasUpdatesSql}
      AND externalId NOT IN (SELECT id FROM incident)) AS missingCount
  FROM importItem AS note WHERE kind = '${ImportItemKind.writing}' AND externalId <> ?1 ORDER BY readAt`,
      values: [sourcePageId],
    });
    if (stopped.length === 0) return noted;
    const knownNow = await this.changes.listKnownRows();
    const all = [...noted];
    // Of several of one page the newest speaks for all: it goes by the note of the first.
    for (const row of new Map(stopped.map((one) => [one.sourcePageId, one])).values()) {
      const note = JSON.parse(row.noteJson) as IImportWritingNote;
      all.push(...(note.leftBehind ?? []), await this.toLeftover(row, note, knownNow));
    }
    return joinByPage(all);
  }

  /**
   * Says what of it is still here.
   *
   * @param sourcePageId - the page of the import that is done. What came from it before is no remainder.
   * @param leftovers - what the import has noted.
   * @returns what somebody has to look at; nothing for a page of which nothing is left.
   */
  async describe(
    sourcePageId: string,
    leftovers: readonly IImportLeftover[],
  ): Promise<readonly IImportProblem[]> {
    const problems: IImportProblem[] = [];
    for (const leftover of leftovers.filter((one) => one.sourcePageId !== sourcePageId)) {
      const { missingCount, pageName, rows } = leftover;
      const lines = await this.changes.describeRemaining(rows, leftover.sourcePageId);
      if (lines.length === 0) continue;
      const source = importSourceNames[leftover.source];
      const things = lines.map((line) =>
        line.names.length === 0 ? line.title : `${line.title} (${describeNames(line)})`,
      );
      problems.push({
        name: words.title(pageName, source),
        text: words.text(joinWords(things), missingCount, source),
      });
    }
    return problems;
  }

  /** @returns what one import has left, by what was here before it and what is here now. */
  private async toLeftover(
    { missingCount, sourcePageId }: IStoppedRow,
    { knownRows, leftBehind = [], report }: IImportWritingNote,
    knownNow: readonly string[],
  ): Promise<IImportLeftover> {
    // One that it ended can have written after it began.
    const ofOthers = new Set([...knownRows, ...leftBehind.flatMap(({ rows }) => rows)]);
    const brought = knownNow.filter((row) => !ofOthers.has(row));
    return {
      ...{ sourcePageId, missingCount, pageName: report.pageName },
      source: readImportSource(report),
      rows: await this.changes.listRemaining(brought, sourcePageId),
    };
  }
}

/** @returns one for each page: with the rows of all, and else what the last one says. */
function joinByPage(leftovers: readonly IImportLeftover[]): readonly IImportLeftover[] {
  const byPage = new Map<string, IImportLeftover>();
  for (const leftover of leftovers) {
    const rows = [...(byPage.get(leftover.sourcePageId)?.rows ?? []), ...leftover.rows];
    byPage.set(leftover.sourcePageId, { ...leftover, rows: [...new Set(rows)] });
  }
  return [...byPage.values()];
}
