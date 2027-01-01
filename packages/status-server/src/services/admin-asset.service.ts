import { renderLetterIcon, statusBaseStyle } from '@stainlex/status';

import { adminScriptText } from '../constants/admin-script-text.constant.js';
import { adminStyle } from '../constants/admin-style.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminAsset } from '../interfaces/i-admin-asset.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { PageBrandService } from './page-brand.service.js';
import { createServerAsset, createStyleAssets, toAssetRoute } from './server-asset.function.js';
import type { TeamImageService } from './team-image.service.js';

/** `/favicon.ico` stays the same address when the name of the page changes. */
const faviconCacheControl = 'public, max-age=300';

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
    const { style, fonts } = await createStyleAssets(`${statusBaseStyle}${adminStyle}`);
    const script = await createServerAsset(
      new TextEncoder().encode(adminScriptText),
      'js',
      'text/javascript; charset=utf-8',
    );
    return new AdminAssetService(style, script, fonts);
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
      ...[this.style, this.script, ...this.fonts].map(toAssetRoute),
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
    const { accentColour, faviconKey, name } = await brands.readBrand();
    const response =
      faviconKey === null
        ? new Response(renderLetterIcon(name, accentColour).toString(), {
            headers: { 'Content-Type': 'image/svg+xml' },
          })
        : await images.serve(faviconKey);
    response.headers.set('Cache-Control', faviconCacheControl);
    return response;
  }
}
