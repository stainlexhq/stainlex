import { monitorThemeFonts } from '@stainlex/monitor';
import { renderLetterIcon, statusBaseStyle } from '@stainlex/status';

import { adminScriptText } from '../constants/admin-script-text.constant.js';
import { adminStyle } from '../constants/admin-style.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminAsset } from '../interfaces/i-admin-asset.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { PageBrandService } from './page-brand.service.js';
import type { TeamImageService } from './team-image.service.js';

/** An asset's address holds its hash, so it never changes. */
const assetCacheControl = 'public, max-age=31536000, immutable';

/** `/favicon.ico` stays the same address when the name of the page changes. */
const faviconCacheControl = 'public, max-age=300';

/** @returns an asset at the address of its own hash. */
async function createAsset(
  body: Uint8Array<ArrayBuffer>,
  extension: string,
  mediaType: string,
): Promise<IAdminAsset> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  // Half of the hash tells two versions of a file apart, and keeps the address short.
  const hash = Array.from(digest.subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0'));
  return { path: `/assets/${hash.join('')}.${extension}`, mediaType, body };
}

/** @returns the answer with an asset. */
function serveAsset({ body, mediaType }: IAdminAsset): Response {
  return new Response(body, {
    headers: { 'Content-Type': mediaType, 'Cache-Control': assetCacheControl },
  });
}

/**
 * The admin's own style, script and typefaces (F50, design appendix §D): made from constants when the server starts and
 * served from memory. No address of a request ever becomes a path on the disk. The team's images are served beside them, out
 * of the public store.
 */
export class AdminAssetService {
  private constructor(
    private readonly style: IAdminAsset,
    private readonly script: IAdminAsset,
    private readonly fonts: readonly IAdminAsset[],
  ) {}

  /** The address of the stylesheet. */
  get stylePath(): string {
    return this.style.path;
  }

  /** The address of the script. */
  get scriptPath(): string {
    return this.script.path;
  }

  /**
   * Builds the files and the addresses they are served at.
   *
   * @returns the service.
   */
  static async create(): Promise<AdminAssetService> {
    const fonts = await Promise.all(
      monitorThemeFonts.map((font) =>
        createAsset(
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
    const encoder = new TextEncoder();
    return new AdminAssetService(
      await createAsset(
        encoder.encode(`${fontFaces.join('')}${statusBaseStyle}${adminStyle}`),
        'css',
        'text/css; charset=utf-8',
      ),
      await createAsset(encoder.encode(adminScriptText), 'js', 'text/javascript; charset=utf-8'),
      fonts,
    );
  }

  /**
   * The routes that serve the files.
   *
   * @param images - the team's images.
   * @param brands - knows the team's name.
   * @returns the lines for the route table.
   */
  buildRoutes(images: TeamImageService, brands: PageBrandService): readonly IOpenRoute[] {
    const access = { role: 'none', limit: RouteLimit.open, scope: RouteScope.none } as const;
    return [
      // A whole office behind one address must not lose the look of the admin, so these are not counted.
      ...[this.style, this.script, ...this.fonts].map((asset): IOpenRoute => ({
        method: 'GET',
        path: asset.path,
        ...access,
        isUncounted: true,
        handle: () => serveAsset(asset),
      })),
      {
        method: 'GET',
        path: '/assets/<hash>.<ext>',
        ...access,
        handle: (request) => images.serve(new URL(request.url).pathname.slice(1)),
      },
      {
        method: 'GET',
        path: '/favicon.ico',
        ...access,
        handle: () => this.serveIcon(images, brands),
      },
    ];
  }

  /** @returns the team's own icon, or the first letter of its name. */
  private async serveIcon(images: TeamImageService, brands: PageBrandService): Promise<Response> {
    const { faviconKey, name } = await brands.readBrand();
    const response =
      faviconKey === null
        ? new Response(renderLetterIcon(name).toString(), {
            headers: { 'Content-Type': 'image/svg+xml' },
          })
        : await images.serve(faviconKey);
    response.headers.set('Cache-Control', faviconCacheControl);
    return response;
  }
}
