import { PageTheme } from '../enums/page-theme.enum.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { IPublicPageSettings } from '../interfaces/i-public-page-settings.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';

/**
 * Reads what an owner has set about the page from its row, with the default of each setting nobody made.
 *
 * @remarks
 * **Every field is copied by its name,** because all of them become public: a setting that is not named here never leaves
 * the database.
 *
 * @param row - the page's row.
 * @returns the fields.
 */
export function readPageFields({
  name,
  timeZone,
  settingsJson,
}: Pick<ISitePageRow, 'name' | 'timeZone' | 'settingsJson'>): PageFields {
  const settings = JSON.parse(settingsJson) as IPublicPageSettings;
  return {
    name,
    timeZone,
    ...readWords(settings),
    ...readLook(settings),
    ...readCustomTexts(settings),
  };
}

/** @returns the settings that are words. */
function readWords(
  settings: IPublicPageSettings,
): Pick<
  PageFields,
  'headline' | 'description' | 'links' | 'isHiddenFromSearch' | 'linkedPagesTitle'
> {
  return {
    headline: settings.headline ?? null,
    description: settings.description ?? null,
    links: (settings.links ?? []).map(({ label, url }) => ({ label, url })),
    isHiddenFromSearch: settings.isHiddenFromSearch ?? false,
    linkedPagesTitle: settings.linkedPagesTitle ?? null,
  };
}

/** @returns the page's colours and images, and whether our line is under it. */
function readLook(
  settings: IPublicPageSettings,
): Pick<
  PageFields,
  | 'theme'
  | 'accentColour'
  | 'logoKey'
  | 'darkLogoKey'
  | 'isNameInLogo'
  | 'faviconKey'
  | 'isPoweredByHidden'
> {
  return {
    theme: settings.theme ?? PageTheme.dark,
    accentColour: settings.accentColour ?? null,
    logoKey: settings.logoKey ?? null,
    darkLogoKey: settings.darkLogoKey ?? null,
    isNameInLogo: settings.isNameInLogo ?? false,
    faviconKey: settings.faviconKey ?? null,
    isPoweredByHidden: settings.isPoweredByHidden ?? false,
  };
}

/** @returns what the team wrote for the page itself. */
function readCustomTexts(
  settings: IPublicPageSettings,
): Pick<PageFields, 'customCss' | 'customHeaderHtml' | 'customFooterHtml'> {
  return {
    customCss: settings.customCss ?? null,
    customHeaderHtml: settings.customHeaderHtml ?? null,
    customFooterHtml: settings.customFooterHtml ?? null,
  };
}
