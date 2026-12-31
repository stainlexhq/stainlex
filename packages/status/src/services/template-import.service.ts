import { importActions } from '../constants/import-actions.constant.js';
import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IKeptRow } from '../interfaces/i-import-merge.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { ITemplate } from '../interfaces/i-template.js';
import type { ITemplateRow } from '../interfaces/i-template-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ImportMergeService } from './import-merge.service.js';

/** Writes the templates of another status page under the ids they had there (F50, design part 3 §13). */
export class TemplateImportService {
  /** @param merges - lets the import run again. */
  constructor(private readonly merges: ImportMergeService) {}

  /**
   * Writes templates, in one batch and one row of the change log.
   *
   * @param request - for whom.
   * @param templates - the templates. A component that is not on the page is not used when a form is filled.
   * @returns those that somebody changed here, so that they stay.
   */
  write(request: IContentRequest, templates: readonly ITemplate[]): Promise<readonly IKeptRow[]> {
    const { pageId } = request.change;
    const kind = ImportedRowKind.template;
    return this.merges.write(request, importActions.templates, async (context) => {
      const rows = templates.map(toRow);
      const presents = await readPresent(
        context.reader,
        rows.map(({ id }) => id),
      );
      const candidates = rows.map((row) => ({
        ...{ id: row.id, incoming: toText(row), present: presents.get(row.id) ?? null },
      }));
      const { dueIds, keptIds, notes } = await this.merges.sort(context, kind, candidates);
      const dueRows = rows.filter(({ id }) => dueIds.has(id));
      return {
        statements: dueRows.map((row) => toUpsert(pageId, row)),
        notes,
        writtenTexts: [{ name: 'templates', text: dueRows.map(({ name }) => name).join('\n') }],
        kept: keptIds.map((id) => ({ kind, id })),
      };
    });
  }
}

/** @returns a template as the database has it. */
function toRow({ componentIds, isTold, ...template }: ITemplate): ITemplateRow {
  return {
    ...{ ...template, componentIdsJson: JSON.stringify(componentIds) },
    isTold: isTold ? 1 : 0,
  };
}

/** @returns the content of a template, for the rule to compare. */
function toText(row: ITemplateRow): string {
  return JSON.stringify(toValues(row));
}

function toValues({
  body,
  componentIdsJson,
  isTold,
  kind,
  name,
  state,
  title,
}: ITemplateRow): Array<string | number> {
  return [name, kind, title, body, state, componentIdsJson, isTold];
}

/** @returns the content of those that are here, by their ids. */
async function readPresent(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const rows = await reader.readAll<ITemplateRow>({
    sql: `SELECT id, name, kind, title, body, state, componentIdsJson, isTold FROM template
  WHERE id IN (SELECT value FROM json_each(?1))`,
    values: [JSON.stringify(ids)],
  });
  return new Map(rows.map((row) => [row.id, toText(row)]));
}

function toUpsert(pageId: string, row: ITemplateRow): IStatusStatement {
  return {
    sql: `INSERT INTO template (id, pageId, name, kind, title, body, state, componentIdsJson, isTold)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, title = excluded.title, body = excluded.body,
    state = excluded.state, componentIdsJson = excluded.componentIdsJson, isTold = excluded.isTold`,
    values: [row.id, pageId, ...toValues(row)],
  };
}
