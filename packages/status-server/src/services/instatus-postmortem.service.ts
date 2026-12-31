import { instatusPostmortem } from '../constants/instatus-words.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { ImportStagingService } from './import-staging.service.js';
import { isPublished } from './instatus-event.function.js';
import type { InstatusPublicPageService } from './instatus-public-page.service.js';
import type { InstatusRow } from './instatus-row.service.js';
import { listVisibleAddresses, readVisibleText } from './visible-html.function.js';

/** @returns whether some words are in a text, as whole words. */
function hasWords(text: string, words: string): boolean {
  return ` ${text} `.includes(` ${words} `);
}

/** @returns what a reader sees of a message of Instatus. */
function readWords(row: InstatusRow): string {
  return readVisibleText(row.optionalText('messageHtml'));
}

/** @returns whether a page shows all the words of a text, and every address in it. */
function isWhollyShown(page: string, html: string): boolean {
  const shown = listVisibleAddresses(page);
  return (
    hasWords(readVisibleText(page), readVisibleText(html)) &&
    [...listVisibleAddresses(html)].every((address) => shown.has(address))
  );
}

/** @returns whether the name or an update of an incident has some words too: its page says them anyway, which would prove nothing. */
function isSaidOtherwise(incident: InstatusRow, words: string): boolean {
  const others = incident
    .rows('updates')
    .filter((one) => one.text('status') !== instatusPostmortem)
    .map(readWords);
  return [incident.name(), ...others].some((one) => hasWords(one, words));
}

/**
 * Finds out which postmortems everybody can read (F50, task 1908).
 *
 * @remarks
 * No account has shown what a draft looks like in Instatus's answers, so nothing in them is taken for a proof. **A postmortem comes over
 * only when the public page of its incident shows its text, and every address in it,** asked for without the key. Whatever else happens, it stays behind, and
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
    private readonly pages: Pick<InstatusPublicPageService, 'readEach'>,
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
    // A trouble that passes is no answer. It is asked again when this list is read again.
    if (isPublic === null) return false;
    const document = { name: incident.name(), updatedAt, isPublic };
    await this.staging.save(run.importId, [
      { kind, externalId, state: ImportItemState.read, document },
    ]);
    return isPublic;
  }

  /** @returns whether the public page shows a postmortem; `null` when nobody could tell now. */
  private async isShown(
    run: IImportRun,
    incident: InstatusRow,
    update: InstatusRow,
  ): Promise<boolean | null> {
    const words = readWords(update);
    if (words === '' || isSaidOtherwise(incident, words)) return false;
    const html = update.optionalText('messageHtml');
    let isKnown = true;
    for await (const { isPassing, text } of this.pages.readEach(run, `/${incident.id()}`)) {
      if (text !== null && isWhollyShown(text, html)) return true;
      isKnown &&= !isPassing;
    }
    return isKnown ? false : null;
  }
}
