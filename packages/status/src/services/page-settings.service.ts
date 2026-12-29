import type { IRandom } from '@stainlex/writer-kit';

import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { INewPage } from '../interfaces/i-new-page.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toChangeTexts } from './change-texts.function.js';
import type { ComponentStatusService } from './component-status.service.js';
import { createStatusId } from './status-id.function.js';

/** The longest name of the page and of a component. */
const longestName = 255;

/** A database holds one page. */
const noPageCondition: IContentWriteCondition = {
  sql: 'NOT EXISTS (SELECT 1 FROM page)',
  values: [],
};

/** Makes the page (F50, design part 1 §0.1). */
export class PageSettingsService {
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
   * @returns the change as logged; for a request that was sent again, the record of the first one.
   * @throws {ChangeRefusedException} when there is a page already, a name is empty or too long, or the time zone is not
   *   known.
   */
  create(request: IContentRequest, page: INewPage): Promise<IChangeRecord> {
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
          ],
          replacedTexts: [],
        };
      },
    });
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
