import type { IRandom } from '@stainlex/writer-kit';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { INewPage } from '../interfaces/i-new-page.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import type { ComponentStatusService } from './component-status.service.js';
import { CustomHtmlService } from './custom-html.service.js';
import { CustomStyleService } from './custom-style.service.js';
import { toFieldTexts } from './page-field-texts.function.js';
import { readPageFields } from './read-page-fields.function.js';
import { createStatusId } from './status-id.function.js';

/** The longest name of the page and of a component. */
const longestName = 255;

/** The columns of the page's row that hold its settings. */
type SettingsRow = Pick<ISitePageRow, 'name' | 'timeZone' | 'settingsJson'>;

/** A database holds one page. */
const noPageCondition: IContentWriteCondition = {
  sql: 'NOT EXISTS (SELECT 1 FROM page)',
  values: [],
};

/** Makes the page, and reads and changes its own name, look and links (F50, design part 1 §0.1, SP-150, SP-151, SP-160 to SP-162). */
export class PageSettingsService {
  private readonly styles = new CustomStyleService();
  private readonly htmls = new CustomHtmlService();

  /**
   * @param store - reads and writes the page.
   * @param statuses - keeps the record of what each component shows.
   * @param random - for the components' ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly statuses: ComponentStatusService,
    private readonly random: IRandom,
  ) {}

  /**
   * Makes the page with its first components, all in one write: there is never half a page.
   *
   * @remarks
   * Two owners who do it at once bring two ids for the page, so its revision cannot keep them apart. The batch itself
   * checks that there is no page yet.
   *
   * @param request - who asks. Its `pageId` is the id the page gets: a request that is sent again must bring the same one.
   * @param page - what it is made from.
   * @param notes - what an import notes of it, in the same write.
   * @returns the change as logged; for a request that was sent again, the record of the first one.
   * @throws {ChangeRefusedException} when there is a page already, a name is empty or too long, or the time zone is not
   *   known.
   */
  create(
    request: IContentRequest,
    page: INewPage,
    notes: readonly IStatusStatement[] = [],
  ): Promise<IChangeRecord> {
    const { name, timeZone, componentNames } = page;
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'create',
        target: { kind: ChangeTargetKind.page, id: pageId, isNew: true },
        writtenTexts: toChangeTexts({ name, timeZone, components: componentNames.join('\n') }),
      },
      plan: async ({ reader, atMs }) => {
        [name, ...componentNames].forEach(assertNamed);
        assertKnownTimeZone(timeZone);
        await assertNoPage(reader);
        return {
          conditions: [noPageCondition],
          statements: [
            {
              sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES (?1, ?2, ?3, '{}', ?4)",
              values: [pageId, name, timeZone, page.suppressionKey],
            },
            this.toComponentsInsert(pageId, componentNames, atMs),
            ...this.statuses.toSpanStatements(pageId, atMs),
            ...notes,
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /**
   * Reads what is set.
   *
   * @param pageId - the page.
   * @returns every field, with the default of those nobody has set.
   * @throws {TargetMissingException} when there is no such page.
   */
  async read(pageId: string): Promise<PageFields> {
    return readPageFields(await requireRow(this.store.reader, pageId));
  }

  /**
   * Changes the page's name and settings.
   *
   * @remarks
   * The images are named by their keys: whoever calls this has put the files into the public store before.
   *
   * @param request - who asks.
   * @param fields - what is to change; a field left out stays as it is, and so does every setting that is not one of them.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the name is empty or too long, the time zone is not known, or a text of the team's
   *   own cannot be on the page.
   * @throws {TargetMissingException} when there is no such page.
   */
  change(request: IContentRequest, fields: Partial<PageFields>): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: toFieldTexts(fields),
      },
      plan: ({ reader }) => this.planChange(reader, pageId, fields),
    });
  }

  /**
   * Works out what {@link change} writes, for a write that does more than this.
   *
   * @param reader - the write's reader.
   * @param pageId - the page.
   * @param fields - as for {@link change}.
   * @returns the plan; rejects as {@link change}.
   */
  async planChange(
    reader: IStatusReader,
    pageId: string,
    fields: Partial<PageFields>,
  ): Promise<IContentWritePlan> {
    const row = await requireRow(reader, pageId);
    const present = readPageFields(row);
    const { name, timeZone, ...settings } = mergeFields(present, fields);
    assertNamed(name);
    assertKnownTimeZone(timeZone);
    this.assertUsable(fields);
    const settingsJson = JSON.stringify({ ...readSettings(row), ...settings });
    return {
      statements: [
        {
          sql: 'UPDATE page SET name = ?2, timeZone = ?3, settingsJson = ?4 WHERE id = ?1',
          values: [pageId, name, timeZone, settingsJson],
        },
      ],
      replacedTexts: toFieldTexts(present, fields),
    };
  }

  /** Refuses a text of the team's own that is new and cannot be on the page, whatever door it comes through. */
  private assertUsable({
    customCss,
    customFooterHtml,
    customHeaderHtml,
  }: Partial<PageFields>): void {
    if (this.styles.findProblem(customCss ?? '') !== null) {
      throw new ChangeRefusedException(ChangeRefusal.customCssUnusable);
    }
    const htmls = [customHeaderHtml ?? '', customFooterHtml ?? ''];
    if (htmls.some((html) => this.htmls.findProblem(html) !== null)) {
      throw new ChangeRefusedException(ChangeRefusal.customHtmlUnusable);
    }
  }

  /** @returns one statement for all components, however many: a database such as D1 limits how many a request may run. */
  private toComponentsInsert(
    pageId: string,
    names: readonly string[],
    atMs: number,
  ): IStatusStatement {
    const components = names.map((name) => ({ id: createStatusId(this.random), name }));
    return {
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt)
  SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.name'), key, ?3, ?3 FROM json_each(?2)`,
      values: [pageId, JSON.stringify(components), atMs],
    };
  }
}

/** Refuses an empty name, or one no header can hold. */
function assertNamed(name: string): void {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  if (name.length > longestName) throw new ChangeRefusedException(ChangeRefusal.nameTooLong);
}

/** Refuses a time zone the page cannot be drawn in: every later publish would fail. */
function assertKnownTimeZone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new ChangeRefusedException(ChangeRefusal.timeZoneUnknown);
  }
}

/** Refuses a second page. */
async function assertNoPage(reader: IStatusReader): Promise<void> {
  const pages = await reader.readAll<object>({ sql: 'SELECT id FROM page LIMIT 1', values: [] });
  if (pages.length > 0) throw new ChangeRefusedException(ChangeRefusal.pageExists);
}

/** @returns the page's row; throws when there is none. */
async function requireRow(reader: IStatusReader, pageId: string): Promise<SettingsRow> {
  const [row] = await reader.readAll<SettingsRow>({
    sql: 'SELECT name, timeZone, settingsJson FROM page WHERE id = ?1',
    values: [pageId],
  });
  if (row === undefined) throw new TargetMissingException(ChangeTargetKind.page);
  return row;
}

/** @returns every setting of the row, those that are not {@link PageFields} too, so that they stay. */
function readSettings({ settingsJson }: SettingsRow): object {
  return JSON.parse(settingsJson) as object;
}
