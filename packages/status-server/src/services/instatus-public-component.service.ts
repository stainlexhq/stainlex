import type { IStatusReader } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { instatusStatuses } from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { SourceProblem } from '../enums/source-problem.enum.js';
import { SourceUnreadableException } from '../exceptions/source-unreadable.exception.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { ILatestComponents, PublicComponents } from '../interfaces/i-instatus-reading.js';
import type { JsonValue } from '../interfaces/i-json-value.js';
import type { IStagedIncident, IStagedTemplate } from '../interfaces/i-staged-documents.js';
import type { ImportStagingService } from './import-staging.service.js';
import type { InstatusPublicPageService } from './instatus-public-page.service.js';
import { InstatusRow } from './instatus-row.service.js';

/** The public list of all components, groups among them (raw 21 §8). */
const listPath = '/components.json';

/** A component that stays behind. */
interface IHiddenRow {
  id: string;
}

/** The status that a component comes over with. */
interface IStatusRow {
  id: string;
  status: string;
}

/** What the staging table has of components. */
type StagedKind = ImportItemKind.component | ImportItemKind.componentGroup;

/** @returns a component with the status that the page shows by now; nothing when that is the same, and for a group, which has none. */
function withLatestStatus(
  { document, ...item }: IImportItem<StagedKind>,
  latest: PublicComponents,
): IImportItem[] {
  if (!('status' in document)) return [];
  const status = instatusStatuses.get(latest.get(item.externalId) ?? '');
  if (status === undefined || String(status) === document.status) return [];
  return [{ ...item, document: { ...document, status } }];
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
 * one, so the public list decides, and `archivedAt` besides. **Without that list the import stops:** it would have to guess. The list is
 * read directly before the components and directly after them, and what either copy lacks stays behind. A cache may keep it for about
 * three minutes (raw 20 §6), so one that was hidden within those can still come over.
 */
export class InstatusPublicComponentService {
  /**
   * @param pages - asks the public page.
   * @param staging - has the components.
   * @param reader - knows the components here.
   */
  constructor(
    private readonly pages: Pick<InstatusPublicPageService, 'readEach'>,
    private readonly staging: ImportStagingService,
    private readonly reader: IStatusReader,
  ) {}

  /**
   * Reads which components and groups readers see now, with the status that the page shows of each.
   *
   * @param run - the reading.
   * @returns the statuses in Instatus's words, by the ids.
   * @throws {SourceUnreadableException} when the public list cannot be read, or has another form.
   */
  async read(run: IImportRun): Promise<PublicComponents> {
    let lastStatus = 0;
    for await (const { status, text } of this.pages.readEach(run, listPath)) {
      lastStatus = status;
      const document = text === null ? undefined : parseJson(text);
      if (document === undefined) continue;
      const rows = InstatusRow.readList([document], listPath).flatMap((one) =>
        one.rows('components'),
      );
      return new Map(rows.map((row) => [row.id(), row.text('status')]));
    }
    const { publicPageUnread } = SourceProblem;
    throw new SourceUnreadableException(
      ...([ImportSource.instatus, publicPageUnread, listPath, lastStatus] as const),
    );
  }

  /**
   * Looks at all components that are staged once more, now that their list is read to its end.
   *
   * @param importId - the import.
   * @param first - what the page showed before.
   * @param latest - what it shows now.
   * @returns what to write and what goes: those that one of the two lacks, and those with another status by now.
   */
  async compareWithLatest(
    importId: string,
    first: PublicComponents,
    latest: PublicComponents,
  ): Promise<ILatestComponents> {
    const removed: Array<IImportItem<StagedKind>> = [];
    const changed: IImportItem[] = [];
    const { batchSize } = importRules;
    for (const kind of [ImportItemKind.component, ImportItemKind.componentGroup] as const) {
      for await (const batch of this.staging.readBatches(importId, kind, batchSize)) {
        const isShown = ({ externalId: id }: IImportItem): boolean => first.has(id) && latest.has(id);
        removed.push(...batch.filter((item) => !isShown(item)));
        changed.push(...batch.filter(isShown).flatMap((item) => withLatestStatus(item, latest)));
      }
    }
    const hidden = removed.map(({ document, externalId }) =>
      toHiddenComponent(externalId, document.name),
    );
    return { items: [...changed, ...hidden], removed };
  }

  /**
   * Makes what names components agree with those that come over. Templates lose the ones that stay behind; whatever else names one loses it
   * when it is written, since it is not on the page. One that an earlier import has brought is still here, and stays in them. Incidents
   * and maintenances get the status that the page shows of each now.
   *
   * @param importId - the import, of which the components are read.
   * @param items - rows of any kind.
   * @returns the rows.
   */
  async alignNamed(
    importId: string,
    items: readonly IImportItem[],
  ): Promise<readonly IImportItem[]> {
    const kinds = new Set(items.map(({ kind }) => kind));
    const hiddenIds = kinds.has(ImportItemKind.template)
      ? await this.listHidden(importId)
      : new Set<string>();
    const statuses = kinds.has(ImportItemKind.incident)
      ? await this.listStatuses(importId)
      : new Map<string, string>();
    return items.map((item) => {
      if (item.kind === ImportItemKind.template) {
        const document = item.document as IStagedTemplate;
        const components = document.components.filter(({ id }) => !hiddenIds.has(id));
        return { ...item, document: { ...document, components } };
      }
      if (item.kind !== ImportItemKind.incident) return item;
      const document = item.document as IStagedIncident;
      const components = document.components.map(({ id, status }) => ({
        ...{ id, status: statuses.get(id) ?? status },
      }));
      return { ...item, document: { ...document, components } };
    });
  }

  /** @returns the components that stay behind and are not here either. */
  private async listHidden(importId: string): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<IHiddenRow>({
      sql: `SELECT externalId AS id FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND NOT EXISTS (SELECT 1 FROM component WHERE component.id = externalId)`,
      values: [importId, ImportItemKind.hiddenComponent],
    });
    return new Set(rows.map(({ id }) => id));
  }

  /** @returns the status that each component comes over with. */
  private async listStatuses(importId: string): Promise<ReadonlyMap<string, string>> {
    const rows = await this.reader.readAll<IStatusRow>({
      sql: `SELECT externalId AS id, documentJson ->> 'status' AS status FROM importItem WHERE importId = ?1 AND kind = ?2`,
      values: [importId, ImportItemKind.component],
    });
    return new Map(rows.map(({ id, status }) => [id, status]));
  }
}

/**
 * Makes the row of a component or a group that readers do not see.
 *
 * @param id - its id.
 * @param name - its name, all that is kept of it.
 * @returns the row.
 */
export function toHiddenComponent(
  id: string,
  name: string,
): IImportItem<ImportItemKind.hiddenComponent> {
  return {
    ...{ kind: ImportItemKind.hiddenComponent, externalId: id, state: ImportItemState.read },
    document: { id, name },
  };
}
