import type { IStatusReader } from '@stainlex/status';

import { importSourceNames } from '../constants/import-source-names.constant.js';
import { joinWords } from '../constants/import-report-words.constant.js';
import { importLeftoverWords as words } from '../constants/import-problem-words.constant.js';
import { hasUpdatesSql } from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportWritingNote } from '../interfaces/i-import-run.js';
import type { IImportProblem } from '../interfaces/i-import-writing.js';
import type { ImportChangeService } from './import-change.service.js';
import { describeNames } from './import-lines.function.js';
import { readImportSource } from './import-source.function.js';

/** An import of another page that was stopped while it was written. */
interface IStoppedRow {
  importId: string;
  /** The id of the page at its service. */
  sourcePageId: string;
  noteJson: string;
  /** How many of its incidents and maintenances are not here. */
  missingCount: number;
}

/** Finds out what stopped imports of other pages have left here, before another import ends them (F50, task 1910). */
export class ImportLeftoverService {
  /**
   * @param reader - reads the staging table and the page.
   * @param changes - knows what an import has written.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly changes: Pick<ImportChangeService, 'listNew'>,
  ) {}

  /**
   * Says what each of them has left. Of several of one page the newest speaks for all: it goes by the note of the first.
   *
   * @param importId - the import whose incidents are here now. What it has itself is no remainder.
   * @param sourcePageId - its page: an earlier import of that one is the same again.
   * @returns what somebody has to look at; nothing for an import that had written nothing.
   */
  async describe(importId: string, sourcePageId: string): Promise<readonly IImportProblem[]> {
    const stopped = await this.reader.readAll<IStoppedRow>({
      sql: `SELECT importId, externalId AS sourcePageId, documentJson AS noteJson, (SELECT COUNT(*) FROM importItem
    WHERE importId = note.importId AND kind = '${ImportItemKind.incident}' AND ${hasUpdatesSql}
      AND externalId NOT IN (SELECT id FROM incident)) AS missingCount
  FROM importItem AS note WHERE kind = '${ImportItemKind.writing}' AND importId <> ?1 AND externalId <> ?2 ORDER BY readAt`,
      values: [importId, sourcePageId],
    });
    const newest = new Map(stopped.map((row) => [row.sourcePageId, row]));
    const problems: IImportProblem[] = [];
    for (const [pageId, { importId: stoppedId, missingCount, noteJson }] of newest) {
      const note = JSON.parse(noteJson) as IImportWritingNote;
      const lines = await this.changes.listNew(stoppedId, note, await this.findRemaining(pageId));
      if (lines.length === 0) continue;
      const source = importSourceNames[readImportSource(note.report)];
      const things = lines.map((line) =>
        line.names.length === 0 ? line.title : `${line.title} (${describeNames(line)})`,
      );
      problems.push({
        name: words.title(note.report.pageName, source),
        text: words.text(joinWords(things), missingCount, source),
      });
    }
    return problems;
  }

  /** @returns the ids of what is on the page here and in no import of another page than this one. */
  private async findRemaining(sourcePageId: string): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<{ id: string }>({
      sql: `SELECT id FROM component WHERE archivedAt IS NULL UNION SELECT id FROM componentGroup
  UNION SELECT id FROM incident UNION SELECT id FROM template
  EXCEPT SELECT externalId FROM importItem WHERE importId NOT IN
    (SELECT importId FROM importItem WHERE kind = '${ImportItemKind.import}' AND externalId = ?1)`,
      values: [sourcePageId],
    });
    return new Set(rows.map(({ id }) => id));
  }
}
