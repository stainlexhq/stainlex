import { PageTheme } from '../enums/page-theme.enum.js';
import type { PageBrand } from '../interfaces/i-page-brand.js';
import { resolveBrandColours } from './brand-colours.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** The height a logo is drawn at, in pixels. A sharp one has twice as many. */
export const logoHeight = 28;

/** The colours of the letter in the browser's tab for a team without a colour. */
const letterColours = { button: '#51635a', onButton: '#ffffff' };

/**
 * Draws the team's logo and name, for the header of the page and of the admin (F50, look §11). Without a logo the name
 * stands alone; with one that shows the name already, the logo does, and the name is what a screen reader says for it.
 *
 * @param brand - the name, the logos and the theme they are shown in.
 * @param title - the name as it is written here.
 * @param toAddress - finds the address of an image by its key.
 * @returns what goes into the element `.status-brand`.
 */
export function renderBrand(
  brand: PageBrand,
  title: string,
  toAddress: (key: string) => string,
): SafeHtml {
  const hasLogo = brand.logoKey !== null || brand.darkLogoKey !== null;
  return hasLogo && brand.isNameInLogo
    ? safeHtml`${renderLogo(brand, title, toAddress)}`
    : safeHtml`${renderLogo(brand, '', toAddress)}<span class="status-name">${title}</span>`;
}

/** @returns the logo for the theme, or both where the reader's device decides. Its text is empty while the name stands beside it. */
function renderLogo(
  { theme, logoKey, darkLogoKey }: PageBrand,
  text: string,
  toAddress: (key: string) => string,
): SafeHtml | string {
  const lightKey = logoKey ?? darkLogoKey;
  const darkKey = darkLogoKey ?? logoKey;
  if (lightKey === null || darkKey === null) return '';
  const image = (key: string): SafeHtml =>
    safeHtml`<img src="${toAddress(key)}" alt="${text}" height="${logoHeight}">`;
  if (theme !== PageTheme.auto || lightKey === darkKey) {
    return image(theme === PageTheme.light ? lightKey : darkKey);
  }
  return safeHtml`<picture><source media="(prefers-color-scheme: dark)" srcset="${toAddress(darkKey)}">${image(lightKey)}</picture>`;
}

/**
 * Draws the icon of the browser's tab for a team that has none of its own: the first letter of its name.
 *
 * @param name - the page's name.
 * @param accentColour - the team's own colour; `null` for none.
 * @returns the drawing, a file of its own, in the colours of the team's button, or in a grey that shows on a light and on a
 *   dark tab.
 */
export function renderLetterIcon(name: string, accentColour: string | null): SafeHtml {
  const { button, onButton } = resolveBrandColours(accentColour, PageTheme.light) ?? letterColours;
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? '';
  return safeHtml`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${button}"/><text x="16" y="23" fill="${onButton}" font-family="system-ui, sans-serif" font-size="20" font-weight="600" text-anchor="middle">${letter}</text></svg>
`;
}
