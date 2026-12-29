import { peopleWords } from '../constants/people-words.constant.js';
import { returnPathRules } from '../constants/return-path-rules.constant.js';
import { renderMessage } from './admin-message.function.js';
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
  const query = new URLSearchParams({ [returnPathRules.fieldName]: path }).toString();
  return renderMessage({
    tone: 'ask',
    title,
    text: safeHtml`<a href="/sign-in?${query}">${link}</a> ${end}`,
  });
}
