import { isColourText, signUpStyle, statusBaseStyle, writeBrandStyle } from '@stainlex/status';

import { adminDoorStyle } from '../constants/admin-door-style.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { IStyleAssets } from '../interfaces/i-style-assets.js';
import { createStyleAssets, toAssetRoute } from './server-asset.function.js';
import type { TeamImageService } from './team-image.service.js';

/** Long enough that the way through the pages loads it once, short enough that an upgrade is seen on the same day. */
const brandCacheControl = 'public, max-age=3600';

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
   * Finds the stylesheet with the team's own colour, which is loaded after ours. Its address says the colour, so that the server
   * reads nothing to answer it.
   *
   * @param accentColour - the colour of the page.
   * @returns the address; `null` for a page in our colours.
   */
  toBrandPath(accentColour: string | null): string | null {
    return accentColour === null || !isColourText(accentColour)
      ? null
      : `/brand/${accentColour.slice(1).toLowerCase()}.css`;
  }

  /**
   * The routes that serve the files.
   *
   * @param images - the team's images.
   * @returns the lines for the route table.
   */
  buildRoutes(images: Pick<TeamImageService, 'serve'>): readonly IOpenRoute[] {
    const { fonts, style } = this.assets;
    const access = { role: 'none', limit: RouteLimit.open, scope: RouteScope.none } as const;
    return [
      ...[style, ...fonts].map(toAssetRoute),
      {
        method: 'GET',
        path: '/brand/<colour>.css',
        ...access,
        isUncounted: true,
        handle: (_request, { parameters }) =>
          answerBrandStyle(`#${parameters.get('colour') ?? ''}`),
      },
      {
        method: 'GET',
        path: '/assets/<hash>.<ext>',
        ...access,
        handle: (request) => images.serve(new URL(request.url).pathname.slice(1)),
      },
    ];
  }
}

/** @returns the style for a colour; throws a refusal with 404 for a text that is none. */
function answerBrandStyle(accentColour: string): Response {
  if (!isColourText(accentColour)) throw new RequestRefusedException(404);
  return new Response(writeBrandStyle(accentColour), {
    headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': brandCacheControl },
  });
}
