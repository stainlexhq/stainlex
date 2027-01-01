import { monitorThemeFonts } from '@stainlex/monitor';

import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminAsset } from '../interfaces/i-admin-asset.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { IStyleAssets } from '../interfaces/i-style-assets.js';

/** An asset's address holds its hash, so it never changes. */
const assetCacheControl = 'public, max-age=31536000, immutable';

/**
 * Makes a file that a listener serves from memory.
 *
 * @param body - its bytes.
 * @param extension - the ending of its address.
 * @param mediaType - its media type.
 * @returns the file at the address of its own hash.
 */
export async function createServerAsset(
  body: Uint8Array<ArrayBuffer>,
  extension: string,
  mediaType: string,
): Promise<IAdminAsset> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  // Half of the hash tells two versions of a file apart, and keeps the address short.
  const hash = Array.from(digest.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0'));
  return { path: `/assets/${hash.join('')}.${extension}`, mediaType, body };
}

/**
 * Makes a stylesheet and the typefaces it names.
 *
 * @param rules - the rules.
 * @returns the stylesheet, which begins with the typefaces, and the typefaces.
 */
export async function createStyleAssets(rules: string): Promise<IStyleAssets> {
  const fonts = await Promise.all(
    monitorThemeFonts.map((font) =>
      createServerAsset(
        Uint8Array.from(atob(font.woff2Base64), (character) => character.charCodeAt(0)),
        'woff2',
        'font/woff2',
      ),
    ),
  );
  const fontFaces = monitorThemeFonts.map(
    (font, index) =>
      `/* ${font.copyright}. SIL Open Font License 1.1. */\n` +
      `@font-face { font-family: '${font.family}'; src: url('${fonts[index]?.path ?? ''}') format('woff2'); ` +
      `font-weight: 400 600; font-display: swap; }\n`,
  );
  const style = await createServerAsset(
    new TextEncoder().encode(`${fontFaces.join('')}${rules}`),
    'css',
    'text/css; charset=utf-8',
  );
  return { style, fonts };
}

/**
 * Makes the route of a file. A whole office behind one address must not lose the look of a page, so it is not counted.
 *
 * @param asset - the file.
 * @returns its line for the route table.
 */
export function toAssetRoute({ body, mediaType, path }: IAdminAsset): IOpenRoute {
  const headers = { 'Content-Type': mediaType, 'Cache-Control': assetCacheControl };
  return {
    method: 'GET',
    path,
    role: 'none',
    limit: RouteLimit.open,
    scope: RouteScope.none,
    isUncounted: true,
    handle: () => new Response(body, { headers }),
  };
}
