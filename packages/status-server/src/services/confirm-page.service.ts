import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISubscription } from '../interfaces/i-subscription.js';
import { safeHtml } from './safe-html.function.js';
import type { SubscriberPageService } from './subscriber-page.service.js';
import type { SubscriptionService } from './subscription.service.js';

/** The field with the words the person saw when they pressed the button. */
const agreedField = 'agreed';

const words = subscriberWords.confirm;

/**
 * The page behind the link that confirms a sign-up (F50, design part 2 §10.1). It says what the person agrees to, and only its
 * button does it: programs that check mail for harm open every link in it.
 */
export class ConfirmPageService {
  /**
   * @param subscriptions - finds and confirms the subscription.
   * @param pages - draws the frame.
   */
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly pages: SubscriberPageService,
  ) {}

  /**
   * Shows what the link is for. It changes nothing.
   *
   * @param linkToken - the token of the link.
   * @returns the page with the button; that it is done, for somebody who has confirmed; 404 for a link that does not work.
   */
  async show(linkToken: string): Promise<Response> {
    const subscription = await this.subscriptions.find(linkToken);
    if (subscription === null) return this.answerDead();
    return subscription.isActive
      ? this.answerConfirmed()
      : this.answerQuestion(subscription, words.notYou);
  }

  /**
   * Confirms, when the words the person saw are still what they would get.
   *
   * @param linkToken - the token of the link.
   * @param request - the request with the form.
   * @returns the page that says so; the question again when the choice has changed meanwhile.
   */
  async confirm(linkToken: string, request: Request): Promise<Response> {
    const agreedText = await readAgreedText(request);
    const subscription = await this.subscriptions.find(linkToken);
    if (subscription === null) return this.answerDead();
    if (subscription.isActive) return this.answerConfirmed();
    const isDone =
      agreedText === subscription.consentText &&
      (await this.subscriptions.confirm(linkToken, subscription));
    return isDone ? this.answerConfirmed() : this.answerQuestion(subscription, words.changed);
  }

  /** @returns the words the person agrees to, and the button. */
  private answerQuestion({ consentText }: ISubscription, note: string): Promise<Response> {
    return this.pages.answer({
      title: words.title,
      text: consentText,
      content: safeHtml`<form method="post"><input type="hidden" name="${agreedField}" value="${consentText}"><button class="button">${words.button}</button></form>
<p class="lead small">${note}</p>`,
    });
  }

  private answerConfirmed(): Promise<Response> {
    const content = this.pages.renderPageLink(subscriberWords.openPage);
    return this.pages.answer({ ...subscriberWords.confirmed, content });
  }

  private answerDead(): Promise<Response> {
    const content = this.pages.renderPageLink(subscriberWords.signUpAgain, '#get-updates');
    return this.pages.answer({ ...subscriberWords.dead, content }, 404);
  }
}

/** @returns the words that came with the form; `null` for a form without them; rejects with 400 when the body is no form. */
async function readAgreedText(request: Request): Promise<string | null> {
  try {
    const text = (await request.formData()).get(agreedField);
    return typeof text === 'string' ? text : null;
  } catch {
    throw new RequestRefusedException(400);
  }
}
