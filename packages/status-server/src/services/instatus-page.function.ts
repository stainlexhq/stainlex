import { instatusPublicPage } from '../constants/instatus-words.constant.js';
import type { IAccountPage } from '../interfaces/i-import-run.js';
import type { IStagedPage, IStagedPageNotes } from '../interfaces/i-staged-documents.js';
import type { InstatusRow } from './instatus-row.service.js';
import { toHostAddress } from './host-address.function.js';

/** Whose pictures a page has when its owner chose none (raw 20 §5). UNCONFIRMED: that no picture of an owner is there. */
const usualImageHost = 'instatus.com';

/** The two pictures of a page. */
const imageFields = ['logoUrl', 'faviconUrl'] as const;

/** `rgba(51, 177, 126, 1)`: only a colour that nothing shines through. */
const solidColour = /^rgba?\((\d{1,3}), ?(\d{1,3}), ?(\d{1,3})(?:, ?1(?:\.0+)?)?\)$/;

/** @returns a colour with six digits, as the import has it; as Instatus wrote it when it is none here, and empty without one. */
function readColour(row: InstatusRow): string {
  const written = row.optionalText('brandColor').trim();
  const solid = solidColour.exec(written);
  if (solid !== null) {
    return solid
      .slice(1)
      .map((part) => Number(part).toString(16).padStart(2, '0'))
      .join('');
  }
  const digits = written.replace(/^#/, '');
  return /^[\da-f]{3}$/i.test(digits) ? digits.replaceAll(/./g, '$&$&') : digits;
}

/** @returns whether a picture is Instatus's own, which stays there. */
function isUsualImage(address: string): boolean {
  return URL.parse(address)?.hostname === usualImageHost;
}

/** @returns the address of a picture of the owner; empty without one. */
function readImage(row: InstatusRow, field: (typeof imageFields)[number]): string {
  const address = row.optionalText(field);
  return isUsualImage(address) ? '' : address;
}

/** @returns what of the page stays at Instatus, by Instatus's names, for the report. */
function toNotes(row: InstatusRow): IStagedPageNotes {
  const translations = row.objectOrNull('translations');
  const languages = (translations?.fields() ?? []).flatMap(
    (field) => translations?.objectOrNull(field)?.fields() ?? [],
  );
  const own = row.optionalText('language');
  return {
    customCode: row
      .fields()
      .filter((field) => field.startsWith('html') || field === 'cssGlobal')
      .filter((field) => row.optionalText(field).trim() !== '')
      .toSorted(),
    otherLanguages: [...new Set(languages)].filter((language) => language !== own).toSorted(),
    usualImages: imageFields.filter((field) => isUsualImage(row.optionalText(field))),
  };
}

/** @returns whether only some people may read a page. Only one type is known to be for everybody. */
function isPrivate(row: InstatusRow): boolean {
  return row.text('pageType') !== instatusPublicPage;
}

/** @returns where the readers of a page find it: at a domain of its own first, and at Instatus's. */
function listAddresses(row: InstatusRow): string[] {
  const own = toHostAddress(`${row.text('subdomain')}.instatus.com`);
  return [toHostAddress(row.optionalText('customDomain')), own].filter((one) => one !== null);
}

/**
 * Reads what the import needs to know of each page of an account (F50, task 1908).
 *
 * @param row - the page.
 * @returns the page.
 */
export function toInstatusAccountPage(row: InstatusRow): IAccountPage {
  return {
    ...{ id: row.id(), name: row.text('name'), isPrivate: isPrivate(row) },
    url: listAddresses(row)[0] ?? null,
  };
}

/**
 * Turns the settings of a page into those that the import knows (F50, task 1908).
 *
 * @param row - the page.
 * @returns the settings. What Instatus does not give is `null`, so that the page here keeps its own.
 */
export function toInstatusPage(row: InstatusRow): IStagedPage {
  const unknownImage = { updated_at: null, size: null };
  return {
    ...{ id: row.id(), name: row.text('name'), headline: null, page_description: null },
    ...{ url: row.optionalText('websiteUrl'), support_url: row.optionalText('publicEmail') },
    ...{ time_zone: null, hidden_from_search: null },
    ...{ allow_email_subscribers: null, allow_rss_atom_feeds: null },
    ...{ viewers_must_be_team_members: isPrivate(row), ip_restrictions: null },
    css_link_color: readColour(row),
    transactional_logo: { ...unknownImage, original_url: readImage(row, 'logoUrl') },
    favicon_logo: { ...unknownImage, url: readImage(row, 'faviconUrl') },
    ...{ addresses: listAddresses(row), notes: toNotes(row) },
  };
}
