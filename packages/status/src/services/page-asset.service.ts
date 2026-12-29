import { monitorThemeFonts } from '@stainlex/monitor';

import { statusBaseStyle } from '../constants/base-style.constant.js';
import { brandIcon } from '../constants/brand-mark.constant.js';
import { pageStyle } from '../constants/page-style.constant.js';
import type { IPageAssets } from '../interfaces/i-page-assets.js';
import type { IPageFile } from '../interfaces/i-page-file.js';
import type { ISitePage } from '../interfaces/i-site-page.js';

/** An accent colour as the settings save it. Anything else could be a rule of its own in the stylesheet. */
const colourText = /^#[\da-f]{6}$/i;

/** Where the assets are in the store. */
const assetFolder = 'assets/';

/**
 * Makes the files every page of the site loads: the stylesheet, its two typefaces and the icon in the browser's tab (F50,
 * design appendix §E).
 *
 * @remarks
 * Each file is named by the hash of its bytes, so browsers may keep it for a year and a page never meets another version's
 * style. The stylesheet names the typefaces beside it, so it works under any path.
 */
export class PageAssetService {
  /**
   * @param page - the page's look.
   * @returns the keys a page needs and the files to publish.
   */
  async createAssets({ accentColour, faviconKey }: ISitePage): Promise<IPageAssets> {
    const fonts = await Promise.all(
      monitorThemeFonts.map(({ woff2Base64 }) =>
        createFile(
          Uint8Array.from(atob(woff2Base64), (character) => character.charCodeAt(0)),
          'woff2',
        ),
      ),
    );
    const fontFaces = monitorThemeFonts.map(
      ({ copyright, family }, index) =>
        `/* ${copyright}. SIL Open Font License 1.1. */\n` +
        `@font-face { font-family: '${family}'; src: url('${fonts[index]?.key.slice(assetFolder.length) ?? ''}') ` +
        `format('woff2'); font-weight: 400 600; font-display: swap; }\n`,
    );
    const encoder = new TextEncoder();
    const style = await createFile(
      encoder.encode(
        `${fontFaces.join('')}${statusBaseStyle}${pageStyle}${describeAccent(accentColour)}`,
      ),
      'css',
    );
    const files = [...fonts, style];
    if (faviconKey !== null) return { styleKey: style.key, iconKey: faviconKey, files };
    const icon = await createFile(encoder.encode(brandIcon.toString()), 'svg');
    return { styleKey: style.key, iconKey: icon.key, files: [...files, icon] };
  }
}

/** @returns the rule for the team's own accent colour: links and the focus ring (F50 look §11); nothing for ours. */
function describeAccent(accentColour: string | null): string {
  return accentColour !== null && colourText.test(accentColour)
    ? `\n:root { --status-accent: ${accentColour}; --status-focus: ${accentColour}; }\n`
    : '';
}

/** @returns a file at the key of its own hash. */
async function createFile(body: Uint8Array<ArrayBuffer>, extension: string): Promise<IPageFile> {
  const digest = await crypto.subtle.digest('SHA-256', body);
  // Half of the hash tells two versions apart, as for the admin's own files.
  const hash = Array.from(new Uint8Array(digest, 0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  );
  return { key: `${assetFolder}${hash.join('')}.${extension}`, body };
}
