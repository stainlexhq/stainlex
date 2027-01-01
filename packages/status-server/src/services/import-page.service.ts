import { type IContentRequest, isColourText, isSafeLink, type PageFields } from '@stainlex/status';

import { imageSlots } from '../constants/image-slots.constant.js';
import { importProblemWords as words } from '../constants/import-problem-words.constant.js';
import { describePrivatePage } from '../constants/import-report-words.constant.js';
import { usualTimeZone } from '../constants/import-rules.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { settingsLimits } from '../constants/settings-limits.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { ImportRefusedException } from '../exceptions/import-refused.exception.js';
import type { IImageSlot } from '../interfaces/i-image-slot.js';
import type {
  IImportedPage,
  IImportPageParts,
  IImportProblem,
} from '../interfaces/i-import-writing.js';
import type { IStagedPage } from '../interfaces/i-staged-documents.js';
import { findImportSource } from './find-import-source.function.js';
import { isPrivatePage } from './import-facts.function.js';
import { toImportRequest } from './import-request.function.js';
import { resolveImportZone } from './import-time-zone.function.js';
import { toKeptSettings } from './kept-problems.function.js';
import { readPage } from './read-page.function.js';
import { toWholeAddress } from './whole-address.function.js';
import { removeHiddenHtml } from './remove-hidden-html.function.js';

/** Some settings, and what of them could not be brought over. */
interface ISettingsPart {
  fields: Partial<PageFields>;
  problems: readonly IImportProblem[];
}

/**
 * Brings the name, the look and the links of the page over (F50, design part 3 §13).
 *
 * @remarks
 * Only what somebody has set at Statuspage is written: an empty text there never clears one here. What somebody set here stays, and
 * is named. The link colour is kept as it
 * is; whatever draws it finds the shade that can be read (`resolveReadableAccent`), so no colour is refused.
 */
export class ImportPageService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportPageParts) {}

  /**
   * Writes the settings. Without a page here, it makes one with the id it had.
   *
   * @param importId - the import, read to its end.
   * @returns the page, and what must be set by hand.
   * @throws {ImportRefusedException} when only some people may read the page: here everybody could.
   */
  async write(importId: string): Promise<IImportedPage> {
    const { pageImports, random, reader, staging } = this.parts;
    const [item] = await staging.list(importId, ImportItemKind.page, '', 1);
    if (item === undefined) throw new RangeError('There is no page among what was read.');
    const { document } = item;
    const source = await findImportSource(staging, importId);
    if (isPrivatePage(document)) throw new ImportRefusedException(describePrivatePage(source));
    const parts = [
      ...[readWords(document), readColour(document, source)],
      await this.fetchImages(document, source),
    ];
    const pageId =
      (await readPage(reader))?.id ??
      (await this.createPage(toImportRequest(random, document.id), document));
    const fields = parts.reduce<Partial<PageFields>>(
      (all, part) => ({ ...all, ...part.fields }),
      {},
    );
    const kept = await pageImports.write(toImportRequest(random, pageId), fields);
    const problems = parts.flatMap((part) => part.problems);
    return { pageId, problems: [...problems, ...toKeptSettings(kept)] };
  }

  /** Makes the page, without components: they come next. @returns its id. */
  private async createPage(request: IContentRequest, page: IStagedPage): Promise<string> {
    await this.parts.pageImports.create(request, {
      name: page.name,
      timeZone: resolveImportZone(page.time_zone) ?? usualTimeZone,
      componentNames: [],
      suppressionKey: this.parts.secretSource.createSecret(),
    });
    return page.id;
  }

  /** Fetches the images that have a place here. UNCONFIRMED: that `transactional_logo` is the logo of the page (raw 18). */
  private async fetchImages(page: IStagedPage, source: ImportSource): Promise<ISettingsPart> {
    const addresses: ReadonlyMap<IImageSlot['keyName'], string | undefined> = new Map([
      ['logoKey', page.transactional_logo.original_url],
      ['faviconKey', page.favicon_logo.url],
    ]);
    const fields: Partial<PageFields> = {};
    const problems: IImportProblem[] = [];
    for (const slot of imageSlots) {
      const address = addresses.get(slot.keyName) ?? '';
      if (address === '') continue;
      const { error, key } = await this.parts.images.fetchImage(address, slot, source);
      if (error === undefined) fields[slot.keyName] = key;
      else problems.push({ name: slot.label, text: error });
    }
    return { fields, problems };
  }
}

/** @returns the name, the texts, the links, the zone and what search engines are asked. */
function readWords(page: IStagedPage): ISettingsPart {
  const zoneId = resolveImportZone(page.time_zone);
  const links = [
    { label: words.links.website, url: toWholeAddress(page.url?.trim() ?? '') },
    { label: words.links.support, url: toWholeAddress(page.support_url?.trim() ?? '') },
  ].filter(({ url }) => url !== '');
  const usableLinks = links.filter(isUsableLink);
  const headline = readText('headline', page.headline);
  const description = readText('description', page.page_description);
  return {
    fields: {
      name: page.name,
      ...headline.fields,
      ...description.fields,
      ...(zoneId === null ? {} : { timeZone: zoneId }),
      ...(usableLinks.length === 0 ? {} : { links: usableLinks }),
      ...(page.hidden_from_search === null ? {} : { isHiddenFromSearch: page.hidden_from_search }),
    },
    problems: [
      ...headline.problems,
      ...description.problems,
      ...links
        .filter((link) => !isUsableLink(link))
        .map(({ label }) => ({ name: label, text: words.linkUnsafe })),
    ],
  };
}

/**
 * @returns a text that somebody has written; nothing for an empty one, and for one that the settings here would refuse at every
 *   save. Cut off, it would end in the middle of a sentence.
 */
function readText(name: 'headline' | 'description', text: string | null): ISettingsPart {
  const written = removeHiddenHtml(text ?? '').trim();
  const most = settingsLimits[name];
  if (written.length > most) {
    const problem = { name: words[name], text: words.textTooLong(written.length, most) };
    return { fields: {}, problems: [problem] };
  }
  return { fields: written === '' ? {} : { [name]: written }, problems: [] };
}

/** @returns whether a reader can open a link. */
function isUsableLink({ url }: PageFields['links'][number]): boolean {
  return isSafeLink(url) && url.length <= settingsLimits.linkUrl;
}

/** @returns the link colour as the one colour of the page. */
function readColour({ css_link_color: digits }: IStagedPage, source: ImportSource): ISettingsPart {
  const { notAColour } = importSourceWords[source].problems;
  const accentColour = `#${digits.toLowerCase()}`;
  return isColourText(accentColour)
    ? { fields: { accentColour }, problems: [] }
    : { fields: {}, problems: [{ name: words.linkColour, text: notAColour }] };
}
