import { peopleWords } from '../constants/people-words.constant.js';
import { renderMessage } from './admin-message.function.js';
import { toSignInAddress } from './return-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { title, link, end } = peopleWords.signInAgain;

/**
 * Draws what stands on a screen of dangerous actions in the place of its forms, for somebody who signed in more than an
 * hour ago (F50, design part 2 §9.3): so nobody fills in a form that is refused.
 *
 * @param path - the address of the screen, to come back to.
 * @returns the message, with the way to a new sign-in.
 */
export function renderSignInAgain(path: string): SafeHtml {
  return renderMessage({
    tone: 'ask',
    isQuiet: true,
    title,
    text: safeHtml`<a href="${toSignInAddress(path)}">${link}</a> ${end}`,
  });
}

/** @returns the same, in a question that such a person has opened, in the place of its button. */
export function renderSignInAgainLine(path: string): SafeHtml {
  return safeHtml`<p>${title} <a href="${toSignInAddress(path)}">${link}</a> ${end}</p>`;
}
