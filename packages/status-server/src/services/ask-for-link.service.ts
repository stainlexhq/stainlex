import { pageWords, signUpFormParts } from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { SubscriberPageService } from './subscriber-page.service.js';

/** Where the form that asks for a link posts to. */
export const manageLinkPath = '/manage';

/**
 * The pages around asking for the link to a subscription (F50, design part 2 §10.1). The link goes to the address, so none of
 * them tells whether the address is known.
 */
export class AskForLinkService {
  /**
   * @param pages - draws the frame.
   * @param isMailOn - whether a link can be sent at all; without mail nobody is asked for an address.
   */
  constructor(
    private readonly pages: SubscriberPageService,
    private readonly isMailOn: boolean,
  ) {}

  /**
   * Says that a link leads to nobody, and how to get another.
   *
   * @param status - the HTTP status.
   * @returns the page.
   */
  answerNobody(status: 200 | 404): Promise<Response> {
    const content = this.renderQuestion();
    return this.pages.answer({ ...subscriberWords.notSubscribed, content }, status);
  }

  /** @returns the page that asks for the address again. */
  answerRefused(): Promise<Response> {
    const content = this.renderQuestion();
    return this.pages.answer({ ...subscriberWords.linkRefused, content }, 400);
  }

  /** @returns the page after the question, the same for every address. */
  answerAsked(): Promise<Response> {
    const content = this.pages.renderPageLink(subscriberWords.openPage);
    return this.pages.answer({ ...subscriberWords.linkAsked, content });
  }

  /** @returns the form for the address; without mail the way to the public page. */
  private renderQuestion(): SafeHtml {
    if (!this.isMailOn) return this.pages.renderPageLink(subscriberWords.openPage);
    const { button, hint } = subscriberWords.askForLink;
    return safeHtml`<form method="post" action="${manageLinkPath}">
<label class="label" for="email">${pageWords.signUp.address}</label>
<input class="input" id="email" type="email" name="${signUpFormParts.addressField}" autocomplete="email" maxlength="254" required aria-describedby="email-hint">
<button class="button">${button}</button>
</form>
<p class="lead small" id="email-hint">${hint}</p>`;
  }
}
