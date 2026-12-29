import type { IConfirmForm } from '../interfaces/i-confirm-form.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { componentWords } from '../constants/component-words.constant.js';
import { renderSignInAgainLine } from './sign-in-again.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws an act that cannot be taken back (F50, look guide §8.3): folded away, and a question once it is opened.
 *
 * @param forms - draws the hidden fields.
 * @param form - the act.
 * @returns the question. Somebody who signed in more than an hour ago reads what to do first instead of a button that
 *   would refuse them.
 */
export function renderConfirm(forms: AdminFormService, form: IConfirmForm): SafeHtml {
  const { path, member, summary, question, text, buttonLabel, isOpen, field = '' } = form;
  const isAllowed = member.hasRecentSignIn || form.isRecentSignInNeeded === false;
  const keep = safeHtml`<a class="button button-secondary" href="${path}" data-keep>${componentWords.keepIt}</a>`;
  const actions = isAllowed
    ? safeHtml`${field}<div class="actions"><button class="button button-destructive">${buttonLabel}</button>${keep}</div>`
    : renderSignInAgainLine(path);
  return safeHtml`<details class="confirm"${isOpen ? ' open' : ''}><summary>${renderIcon('chevron')}${summary}</summary>
<form class="message message-bad" method="post" action="${path}" autocomplete="off">${renderIcon('major')}<div class="message-body">${forms.renderToken(member)}${forms.renderHiddenFields(form.hiddenFields)}<p><b>${question}</b> ${text}</p>
${actions}</div></form></details>`;
}
