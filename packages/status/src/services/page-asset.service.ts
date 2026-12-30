import { monitorThemeFonts } from '@stainlex/monitor';

import { statusBaseStyle } from '../constants/base-style.constant.js';
import { pageStyle } from '../constants/page-style.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPageAssets } from '../interfaces/i-page-assets.js';
import type { IPageFile } from '../interfaces/i-page-file.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import { isColourText, resolveReadableAccent, toChannels } from './accent-colour.function.js';
import { renderLetterIcon } from './brand.function.js';
import { resolveAccentLight } from './page-light.function.js';
import { assetFolder, toAssetKey } from './to-asset-key.function.js';
import { toDataAddress } from './to-data-address.function.js';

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
   * @param page - the page's name and look.
   * @returns the keys a page needs and the files to publish.
   */
  async createAssets({
    accentColour,
    customCss,
    faviconKey,
    name,
  }: ISitePage): Promise<IPageAssets> {
    const fonts = await Promise.all(
      monitorThemeFonts.map(({ woff2Base64 }) =>
        createFile(
          Uint8Array.from(atob(woff2Base64), (character) => character.charCodeAt(0)),
          'woff2',
        ),
      ),
    );
    const fontAddresses = fonts.map(({ key }) => key.slice(assetFolder.length));
    const encoder = new TextEncoder();
    const style = await createFile(encoder.encode(writeStyle(fontAddresses, accentColour)), 'css');
    const customStyle =
      customCss === null ? null : await createFile(encoder.encode(customCss), 'css');
    const styleKeys = { styleKey: style.key, customStyleKey: customStyle?.key ?? null };
    const files = [...fonts, style, ...(customStyle === null ? [] : [customStyle])];
    if (faviconKey !== null) return { ...styleKeys, iconKey: faviconKey, files };
    const icon = await createFile(encoder.encode(renderLetterIcon(name).toString()), 'svg');
    return { ...styleKeys, iconKey: icon.key, files: [...files, icon] };
  }

  /**
   * Makes the same style for a page that may load nothing, such as the preview in the admin.
   *
   * @param page - the page's look.
   * @returns addresses that hold the files whole.
   */
  createInlineAssets({ accentColour, customCss }: ISitePage): IPageAssetKeys {
    const fontAddresses = monitorThemeFonts.map(
      ({ woff2Base64 }) => `data:font/woff2;base64,${woff2Base64}`,
    );
    const encoder = new TextEncoder();
    const style = encoder.encode(writeStyle(fontAddresses, accentColour));
    return {
      styleKey: toDataAddress('text/css', style),
      customStyleKey:
        customCss === null ? null : toDataAddress('text/css', encoder.encode(customCss)),
      iconKey: 'data:,',
      scriptKey: null,
      isInline: true,
    };
  }
}

/** @returns the stylesheet, with the typefaces at these addresses. */
function writeStyle(fontAddresses: readonly string[], accentColour: string | null): string {
  const fontFaces = monitorThemeFonts.map(
    ({ copyright, family }, index) =>
      `/* ${copyright}. SIL Open Font License 1.1. */\n` +
      `@font-face { font-family: '${family}'; src: url('${fontAddresses[index] ?? ''}') ` +
      `format('woff2'); font-weight: 400 600; font-display: swap; }\n`,
  );
  return `${fontFaces.join('')}${statusBaseStyle}${pageStyle}${describeAccent(accentColour)}`;
}

/**
 * @returns the rules for the team's own accent colour: links, the focus ring, and the light behind the headline (F50 look
 *   §11); nothing for ours. The colours of the states stay, because they mean something. Each theme gets the shade of the
 *   accent that can be read there, since no one colour is readable on a light and on a dark page.
 */
function describeAccent(accentColour: string | null): string {
  if (accentColour === null || !isColourText(accentColour)) return '';
  const light = resolveReadableAccent(accentColour, PageTheme.light);
  const dark = resolveReadableAccent(accentColour, PageTheme.dark);
  const accent = `light-dark(${light}, ${dark})`;
  const writeLight = (name: Parameters<typeof resolveAccentLight>[2]): string => {
    const [onLight, onDark] = ([PageTheme.light, PageTheme.dark] as const).map((theme) => {
      const { colour, alpha } = resolveAccentLight(accentColour, theme, name);
      return `rgb(${toChannels(colour).join(' ')} / ${alpha})`;
    });
    return `light-dark(${onLight ?? ''}, ${onDark ?? ''})`;
  };
  return `
:root { --status-accent: ${accent}; --status-focus: ${accent}; --status-glow: ${writeLight('glow')}; --status-dots: ${writeLight('dots')}; }
.is-degraded, .is-partial, .is-major { --status-glow: ${writeLight('glowInTrouble')}; }
`;
}

/** @returns a file at the key of its own hash. */
async function createFile(body: Uint8Array<ArrayBuffer>, extension: string): Promise<IPageFile> {
  return { key: await toAssetKey(body, extension), body };
}
