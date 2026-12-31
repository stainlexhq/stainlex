import { instatusPostmortem } from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { ImportStagingService } from './import-staging.service.js';
import { isPublished } from './instatus-event.function.js';
import type { InstatusPublicPageService } from './instatus-public-page.service.js';
import type { InstatusRow } from './instatus-row.service.js';
import { readVisibleText } from './visible-text.function.js';

/** @returns whether some words are in a text, as whole words. */
function hasWords(text: string, words: string): boolean {
  return ` ${text} `.includes(` ${words} `);
}

/** @returns what a reader sees of a message of Instatus. */
function readWords(row: InstatusRow): string {
  return readVisibleText(row.optionalText('messageHtml'));
}

/**
 * Finds out which postmortems everybody can read (F50, task 1908).
 *
 * @remarks
 * No account has shown what a draft looks like in Instatus's answers, so nothing in them is taken for a proof. **A postmortem comes over
 * only when the public page of its incident shows its text,** asked for without the key. Whatever else happens, it stays behind, and
 * the report names the incident.
 *
 * By the records the page is sent with its text in it (raw 20 §5, read with plain requests). If a browser were needed after all, no
 * text would be found, and all of them would stay behind.
 */
export class InstatusPostmortemService {
  /**
   * @param pages - asks the public page.
   * @param staging - keeps what was found out: never the text.
   */
  constructor(
    private readonly pages: Pick<InstatusPublicPageService, 'read'>,
    private readonly staging: ImportStagingService,
  ) {}

  /**
   * Looks at the page of each public incident that has a postmortem. What was found out before a stop is not asked for again.
   *
   * @param run - the reading, whose pace this keeps to.
   * @param incidents - the rows of one answer.
   * @returns the ids of the updates that are postmortems everybody can read.
   */
  async listPublic(
    run: IImportRun,
    incidents: readonly InstatusRow[],
  ): Promise<ReadonlySet<string>> {
    const publicIds = new Set<string>();
    for (const incident of incidents.filter(isPublished)) {
      for (const update of incident.rows('updates')) {
        if (update.text('status') !== instatusPostmortem) continue;
        if (await this.isPublic(run, incident, update)) publicIds.add(update.id());
      }
    }
    return publicIds;
  }

  /** @returns whether readers see a postmortem, by what is noted or by the page of its incident. */
  private async isPublic(
    run: IImportRun,
    incident: InstatusRow,
    update: InstatusRow,
  ): Promise<boolean> {
    const { postmortem: kind } = ImportItemKind;
    const [externalId, updatedAt] = [update.id(), update.time('updatedAt')];
    const known = await this.staging.find(run.importId, kind, externalId);
    if (known?.document.updatedAt === updatedAt) return known.document.isPublic;
    const isPublic = await this.isShown(run, incident, update);
    const document = { name: incident.name(), updatedAt, isPublic };
    await this.staging.save(run.importId, [
      { kind, externalId, state: ImportItemState.read, document },
    ]);
    return isPublic;
  }

  private async isShown(
    run: IImportRun,
    incident: InstatusRow,
    update: InstatusRow,
  ): Promise<boolean> {
    const words = readWords(update);
    const others = incident
      .rows('updates')
      .filter((one) => one.text('status') !== instatusPostmortem)
      .map(readWords);
    // What the page says anyway would prove nothing.
    if (words === '' || [incident.name(), ...others].some((one) => hasWords(one, words))) {
      return false;
    }
    const { text } = await this.pages.read(run, `/${incident.id()}`);
    return text !== null && hasWords(readVisibleText(text), words);
  }
}
