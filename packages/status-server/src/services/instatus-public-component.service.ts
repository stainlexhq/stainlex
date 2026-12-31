import type { IStatusReader } from '@stainlex/status';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IStagedTemplate } from '../interfaces/i-staged-documents.js';
import type { ImportStagingService } from './import-staging.service.js';
import type { InstatusPublicPageService } from './instatus-public-page.service.js';
import { InstatusRow } from './instatus-row.service.js';

/** The public list of all components, groups among them (raw 21 §8). */
const listPath = '/components.json';

/** A component that stays behind. */
interface IHiddenRow {
  id: string;
}

/** @returns the JSON in a text; `undefined` when it is none. */
function parseJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

/**
 * Knows which components the public page at Instatus shows, since only those come over (F50, task 1908).
 *
 * @remarks
 * Here nothing hides a component yet, so one that is hidden there would be public. No account has shown how the API tells a hidden
 * one, so the public list decides, and `archivedAt` besides. **Without that list the import stops:** it would have to guess.
 */
export class InstatusPublicComponentService {
  /**
   * @param pages - asks the public page.
   * @param staging - keeps the list, so that it is asked for once.
   * @param reader - knows the components here.
   */
  constructor(
    private readonly pages: Pick<InstatusPublicPageService, 'read'>,
    private readonly staging: ImportStagingService,
    private readonly reader: IStatusReader,
  ) {}

  /**
   * Finds out which components and groups readers see.
   *
   * @param run - the reading.
   * @returns their ids.
   * @throws {SourceUnreadableException} when the public list cannot be read, or has another form.
   */
  async readIds(run: IImportRun): Promise<ReadonlySet<string>> {
    const { importId, pageId } = run;
    const { publicComponents: kind } = ImportItemKind;
    const known = await this.staging.find(importId, kind, pageId);
    if (known !== null) return new Set(known.document.ids);
    const { status, text } = await this.pages.read(run, listPath);
    const document = text === null ? undefined : parseJson(text);
    if (document === undefined) {
      const { publicPageUnread } = SourceProblem;
      throw new SourceUnreadableException(
        ...([ImportSource.instatus, publicPageUnread, listPath, status] as const),
      );
    }
    const ids = InstatusRow.readList([document], listPath)
      .flatMap((list) => list.rows('components'))
      .map((row) => row.id());
    await this.staging.save(importId, [
      { kind, externalId: pageId, state: ImportItemState.read, document: { ids } },
    ]);
    return new Set(ids);
  }

  /**
   * Takes the components that stay behind out of templates. Whatever else names one loses it when it is written, since it is not on the
   * page. One that an earlier import has brought is still here, and stays in them.
   *
   * @param importId - the import, of which the components are read.
   * @param items - rows of templates, and others.
   * @returns the rows.
   */
  async withoutHidden(
    importId: string,
    items: readonly IImportItem[],
  ): Promise<readonly IImportItem[]> {
    if (!items.some(({ kind }) => kind === ImportItemKind.template)) return items;
    const rows = await this.reader.readAll<IHiddenRow>({
      sql: `SELECT externalId AS id FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND NOT EXISTS (SELECT 1 FROM component WHERE component.id = externalId)`,
      values: [importId, ImportItemKind.hiddenComponent],
    });
    const hiddenIds = new Set(rows.map(({ id }) => id));
    return items.map((item) => {
      if (item.kind !== ImportItemKind.template) return item;
      const document = item.document as IStagedTemplate;
      const components = document.components.filter(({ id }) => !hiddenIds.has(id));
      return { ...item, document: { ...document, components } };
    });
  }
}
