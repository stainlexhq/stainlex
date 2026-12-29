import { monitorThemeFonts } from '@stainlex/monitor';
import { brandIcon, statusBaseStyle } from '@stainlex/status';

import { adminScriptText } from '../constants/admin-script-text.constant.js';
import { adminStyle } from '../constants/admin-style.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAdminAsset } from '../interfaces/i-admin-asset.js';
import type { IOpenRoute } from '../interfaces/i-route.js';

/** An asset's address holds its hash, so it never changes. */
const assetCacheControl = 'public, max-age=31536000, immutable';

/** `/favicon.ico` stays the same address when the icon changes. */
const faviconCacheControl = 'public, max-age=86400';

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

/**
 * The admin's own style, script, typefaces and icon (F50, design appendix §D): made from constants when the server starts and
 * served from memory. No address of a request ever becomes a path on the disk.
 */
export class AdminAssetService {
  private constructor(
    private readonly style: IAdminAsset,
    private readonly script: IAdminAsset,
    private readonly icon: IAdminAsset,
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

  /** The address of the icon. */
  get iconPath(): string {
    return this.icon.path;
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
      await createAsset(encoder.encode(brandIcon.toString()), 'svg', 'image/svg+xml'),
      fonts,
    );
  }

  /**
   * The routes that serve the files.
   *
   * @returns the lines for the route table.
   */
  buildRoutes(): readonly IOpenRoute[] {
    const access = { role: 'none', limit: RouteLimit.open, scope: RouteScope.none } as const;
    return [
      {
        method: 'GET',
        path: '/assets/<hash>.<ext>',
        ...access,
        handle: (request) => this.serveAsset(new URL(request.url).pathname),
      },
      {
        method: 'GET',
        path: '/favicon.ico',
        ...access,
        handle: () => this.toResponse(this.icon, faviconCacheControl),
      },
    ];
  }

  /** @returns the file at the address, which must be one of ours to the letter. */
  private serveAsset(path: string): Response {
    const asset = [this.style, this.script, this.icon, ...this.fonts].find(
      (file) => file.path === path,
    );
    if (asset === undefined) {
      throw new RequestRefusedException(404);
    }
    return this.toResponse(asset, assetCacheControl);
  }

  private toResponse(asset: IAdminAsset, cacheControl: string): Response {
    return new Response(asset.body, {
      headers: { 'Content-Type': asset.mediaType, 'Cache-Control': cacheControl },
    });
  }
}
