import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { INewPage } from '../interfaces/i-new-page.js';
import type { IKeptRow } from '../interfaces/i-import-merge.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ImportMergeService } from './import-merge.service.js';
import { toFieldTexts } from './page-field-texts.function.js';
import type { PageSettingsService } from './page-settings.service.js';
import { readPageFields } from './read-page-fields.function.js';

/** What a page has of which nobody has set anything. Its name and its zone are always set by somebody. */
const unsetFields = readPageFields({ name: '', timeZone: '', settingsJson: '{}' });

/**
 * Writes the settings of another status page (F50, design part 3 §13).
 *
 * @remarks
 * Each setting is a row of its own to the rule: who changed the name here has said nothing of the logo.
 */
export class PageImportService {
  /**
   * @param merges - lets the import run again.
   * @param pageSettings - knows how the settings are kept.
   */
  constructor(
    private readonly merges: ImportMergeService,
    private readonly pageSettings: PageSettingsService,
  ) {}

  /**
   * Makes the page. Its name and its zone are noted in the same write, so that after a stop they are still known to have come over.
   *
   * @param request - for whom. Its `pageId` is the id the page gets.
   * @param page - what it is made from.
   * @returns the change as logged.
   * @throws {ChangeRefusedException} as `PageSettingsService.create`.
   */
  async create(request: IContentRequest, page: INewPage): Promise<IChangeRecord> {
    const { name, timeZone } = page;
    const notes = await this.merges.toFirstNotes(ImportedRowKind.page, toTexts({ name, timeZone }));
    return this.pageSettings.create(request, page, notes);
  }

  /**
   * Writes settings of the page that is there.
   *
   * @param request - for whom.
   * @param fields - what the old page has. A field left out stays as it is.
   * @returns the settings that somebody made here, by their names, so that they stay.
   * @throws {ChangeRefusedException} as `PageSettingsService.change`.
   */
  write(request: IContentRequest, fields: Partial<PageFields>): Promise<readonly IKeptRow[]> {
    const { pageId } = request.change;
    const kind = ImportedRowKind.page;
    return this.merges.write(request, 'change', async (context) => {
      const { reader } = context;
      const present = toTexts(await readFields(reader, pageId));
      const unset = toTexts(unsetFields);
      const candidates = [...toTexts(fields)].map(([id, incoming]) => ({
        ...{ id, incoming, present: present.get(id) ?? null },
        isUnset: present.get(id) === unset.get(id),
      }));
      const { dueIds, keptIds, notes } = await this.merges.sort(context, kind, candidates);
      const dueFields: Partial<PageFields> = Object.fromEntries(
        Object.entries(fields).filter(([name]) => dueIds.has(name)),
      );
      const plan =
        dueIds.size === 0
          ? { statements: [] }
          : await this.pageSettings.planChange(reader, pageId, dueFields);
      return {
        ...{ ...plan, notes, writtenTexts: toFieldTexts(dueFields) },
        kept: keptIds.map((id) => ({ kind, id })),
      };
    });
  }
}

/** @returns each field as a text, by its name. */
function toTexts(fields: Partial<PageFields>): ReadonlyMap<string, string> {
  return new Map(Object.entries(fields).map(([name, value]) => [name, JSON.stringify(value)]));
}

async function readFields(reader: IStatusReader, pageId: string): Promise<Partial<PageFields>> {
  const [row] = await reader.readAll<Pick<ISitePageRow, 'name' | 'timeZone' | 'settingsJson'>>({
    sql: 'SELECT name, timeZone, settingsJson FROM page WHERE id = ?1',
    values: [pageId],
  });
  return row === undefined ? {} : readPageFields(row);
}
