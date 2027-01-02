import { pageWords, removeTrailingSlashes, signUpFormParts } from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute } from '../interfaces/i-route.js';
import type { ISubscriberRoutesParts } from '../interfaces/i-subscriber-routes-parts.js';
import { manageLinkPath } from './ask-for-link.service.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

const open = { role: 'none', scope: RouteScope.none } as const;

/**
 * The routes by which a reader signs up for emails, changes them and leaves (F50, design appendix §D). Nobody signs in here:
 * whoever has the token of a link is its person.
 */
export class SubscriberRoutesService {
  /** @param parts - what the routes work with. */
  constructor(private readonly parts: ISubscriberRoutesParts) {}

  /** @returns the lines for the route table of the subscriber port. */
  buildRoutes(): readonly IOpenRoute[] {
    return [
      ...(this.parts.sendSwitch === null ? [] : this.buildMailingRoutes(this.parts.sendSwitch)),
      ...this.buildConfirmRoutes(),
      ...this.buildManageRoutes(),
      ...this.buildLeaveRoutes(),
    ];
  }

  /** @returns the routes that have a mail sent to an address somebody typed. */
  private buildMailingRoutes(
    sendSwitch: NonNullable<ISubscriberRoutesParts['sendSwitch']>,
  ): readonly IOpenRoute[] {
    const mailing = { method: 'POST', limit: RouteLimit.signUp, ...open } as const;
    return [
      {
        ...mailing,
        path: signUpFormParts.path,
        readableFrom: new URL(this.parts.publicUrl).origin,
        handle: async (request, context) =>
          (await sendSwitch.isOn()) ? this.signUp(request, context) : this.answerOff(),
      },
      {
        ...mailing,
        path: manageLinkPath,
        handle: async (request, context) =>
          (await sendSwitch.isOn()) ? this.askForLink(request, context) : this.answerOff(),
      },
    ];
  }

  private buildConfirmRoutes(): readonly IOpenRoute[] {
    const { confirmPages } = this.parts;
    const confirm = { path: '/confirm/<token>', limit: RouteLimit.open, ...open } as const;
    return [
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

  private buildManageRoutes(): readonly IOpenRoute[] {
    const { managePages } = this.parts;
    const manage = { path: '/manage/<token>', limit: RouteLimit.open, ...open } as const;
    return [
      {
        method: 'GET',
        ...manage,
        handle: ({ url }, context) =>
          managePages.show(readToken(context), new URL(url).searchParams.has('download')),
      },
      {
        method: 'POST',
        ...manage,
        handle: async (request, context) =>
          managePages.save(readToken(context), await readForm(request)),
      },
    ];
  }

  /** @returns the way out, which no limit and no check of the sender may block. */
  private buildLeaveRoutes(): readonly IOpenRoute[] {
    const { leaving } = this.parts;
    const leave = {
      path: '/leave/<token>',
      limit: RouteLimit.open,
      ...open,
      isUncounted: true,
      isFromAnywhere: true,
    } as const;
    return [
      { method: 'GET', ...leave, handle: () => leaving.show() },
      {
        method: 'POST',
        ...leave,
        handle: (_request, context) => leaving.leave(readToken(context)),
      },
    ];
  }

  /**
   * Takes a sign-up. The answer goes by the form alone, and is the same for every address: "check your mail".
   *
   * @returns for the page's script no more than a status; for a browser without it the way back to the message on the page.
   */
  private async signUp(request: Request, { clientAddress }: IRouteContext): Promise<Response> {
    const { limits, publicUrl, runAfterAnswer, signUpDayRate, signUps } = this.parts;
    const form = await readForm(request);
    const wish = await signUps.readWish(form);
    const isFromScript = request.headers.get('Accept') === 'application/json';
    if (wish === null) {
      return isFromScript ? new Response(null, { status: 400 }) : this.answerRefused();
    }
    await limits.countForm('signUp', clientAddress);
    // A program is told the same as a person, so it learns nothing to do better.
    if (!signUps.isFromProgram(form)) {
      await limits.countSignUp(signUpDayRate).catch(showWait);
      runAfterAnswer(() => signUps.keep(wish));
    }
    if (isFromScript) return new Response(null, { status: 204 });
    const Location = `${removeTrailingSlashes(publicUrl)}/#${signUpFormParts.sentAnchor}`;
    return new Response(null, { status: 303, headers: { Location } });
  }

  /**
   * Has the link to a subscription sent to its address.
   *
   * @returns the same page for every address, before the address is looked up.
   */
  private async askForLink(request: Request, { clientAddress }: IRouteContext): Promise<Response> {
    const { limits, linkMails, linkQuestions, runAfterAnswer } = this.parts;
    const typed = (await readForm(request)).get(signUpFormParts.addressField);
    const address = typeof typed === 'string' ? toSubscriberAddress(typed) : null;
    if (address === null) return linkQuestions.answerRefused();
    await limits.countForm('manageLink', clientAddress);
    runAfterAnswer(() => linkMails.sendManageLink(address));
    return linkQuestions.answerAsked();
  }

  /** Answers a page that was open since before the mail was switched off. The page's script reads the status alone. */
  private answerOff(): Promise<Response> {
    const { pages } = this.parts;
    const { unreachable: text, unreachableTitle: title } = pageWords.signUp;
    const content = pages.renderPageLink(subscriberWords.openPage);
    return pages.answer({ title, text, content }, 404);
  }

  /** @returns the page that says what is wrong with the form. */
  private answerRefused(): Promise<Response> {
    const { pages } = this.parts;
    const content = pages.renderPageLink(subscriberWords.signUpAgain, '#get-updates');
    return pages.answer({ ...subscriberWords.refused, content }, 400);
  }
}

/** Lets the script of the public page, which is on another host, read how long a pause of sign-up lasts; then refuses as before. */
function showWait(error: unknown): never {
  if (!(error instanceof RequestRefusedException)) throw error;
  const headers = new Map([...error.headers, ['Access-Control-Expose-Headers', 'Retry-After']]);
  throw new RequestRefusedException(error.status, headers, error.words);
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
