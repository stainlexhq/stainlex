import { signUpFormParts } from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { ISubscriberRoutesParts } from '../interfaces/i-subscriber-routes-parts.js';

const open = { role: 'none', scope: RouteScope.none } as const;

/**
 * The routes by which a reader signs up for emails (F50, design appendix §D). Task 1787 adds the ways to leave and to change.
 * Nobody signs in here: whoever has the token of a link is its person.
 */
export class SubscriberRoutesService {
  /** @param parts - what the routes work with. */
  constructor(private readonly parts: ISubscriberRoutesParts) {}

  /** @returns the lines for the route table of the subscriber port. */
  buildRoutes(): readonly IOpenRoute[] {
    const { confirmPages, publicUrl } = this.parts;
    const confirm = { path: '/confirm/<token>', limit: RouteLimit.open, ...open } as const;
    return [
      {
        method: 'POST',
        path: signUpFormParts.path,
        limit: RouteLimit.signUp,
        ...open,
        readableFrom: new URL(publicUrl).origin,
        handle: (request) => this.signUp(request),
      },
      {
        method: 'GET',
        ...confirm,
        handle: (_request, context) => confirmPages.show(readToken(context)),
      },
      {
        method: 'POST',
        ...confirm,
        handle: (request, context) => confirmPages.confirm(readToken(context), request),
      },
    ];
  }

  /**
   * Takes a sign-up. The answer goes by the form alone, and is the same for every address: "check your mail".
   *
   * @returns for the page's script no more than a status; for a browser without it the way back to the message on the page.
   */
  private async signUp(request: Request): Promise<Response> {
    const { publicUrl, runAfterAnswer, signUps } = this.parts;
    const wish = await signUps.readWish(await readForm(request));
    const isFromScript = request.headers.get('Accept') === 'application/json';
    if (wish === null) {
      return isFromScript ? new Response(null, { status: 400 }) : this.answerRefused();
    }
    runAfterAnswer(() => signUps.keep(wish));
    if (isFromScript) return new Response(null, { status: 204 });
    const Location = `${publicUrl.replace(/\/+$/, '')}/#${signUpFormParts.sentAnchor}`;
    return new Response(null, { status: 303, headers: { Location } });
  }

  /** @returns the page that says what is wrong with the form. */
  private answerRefused(): Promise<Response> {
    const { pages } = this.parts;
    const content = pages.renderPageLink(subscriberWords.signUpAgain, '#get-updates');
    return pages.answer({ ...subscriberWords.refused, content }, 400);
  }
}

/** @returns the token of the address. */
function readToken({ parameters }: IRouteContext): string {
  return parameters.get('token') ?? '';
}

/** @returns the form; rejects with 400 when the body is none. */
async function readForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new RequestRefusedException(400);
  }
}
