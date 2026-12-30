import { signUpStyle, statusBaseStyle } from '@stainlex/status';

import { adminDoorStyle } from '../constants/admin-door-style.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { IStyleAssets } from '../interfaces/i-style-assets.js';
import { createStyleAssets, toAssetRoute } from './server-asset.function.js';
import type { TeamImageService } from './team-image.service.js';

/**
 * The style and typefaces of the subscriber port's pages, served from memory, and the team's logos out of the public store
 * (F50, design appendix §D). The pages work without a script, so there is none.
 */
export class SubscriberAssetService {
  private constructor(private readonly assets: IStyleAssets) {}

  /** The address of the stylesheet. */
  get stylePath(): string {
    return this.assets.style.path;
  }

  /**
   * Builds the files and the addresses they are served at.
   *
   * @returns the service.
   */
  static async create(): Promise<SubscriberAssetService> {
    return new SubscriberAssetService(
      await createStyleAssets(`${statusBaseStyle}${signUpStyle}${adminDoorStyle}`),
    );
  }

  /**
   * The routes that serve the files.
   *
   * @param images - the team's images.
   * @returns the lines for the route table.
   */
  buildRoutes(images: Pick<TeamImageService, 'serve'>): readonly IOpenRoute[] {
    const { fonts, style } = this.assets;
    return [
      ...[style, ...fonts].map(toAssetRoute),
      {
        method: 'GET',
        path: '/assets/<hash>.<ext>',
        role: 'none',
        limit: RouteLimit.open,
        scope: RouteScope.none,
        handle: (request) => images.serve(new URL(request.url).pathname.slice(1)),
      },
    ];
  }
}
