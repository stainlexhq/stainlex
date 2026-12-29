import { peopleWords } from '../constants/people-words.constant.js';
import type { IConfirmForm } from '../interfaces/i-confirm-form.js';
import type { AdminFormService } from './admin-form.service.js';
import { renderIcon } from './admin-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws an act that cannot be taken back (F50, look guide §8.3): folded away, and a question once it is opened.
 *
 * @param forms - draws the hidden fields.
 * @param form - the act.
 * @returns the question.
 */
export function renderConfirm(forms: AdminFormService, form: IConfirmForm): SafeHtml {
  const { path, member, summary, question, text, buttonLabel, isOpen } = form;
  return safeHtml`<details class="confirm"${isOpen ? ' open' : ''}><summary>${renderIcon('chevron')}${summary}</summary>
<form class="message message-bad" method="post" action="${path}" autocomplete="off">${renderIcon('major')}<div class="message-body">${forms.renderToken(member)}${forms.renderHiddenFields(form.hiddenFields)}<p><b>${question}</b> ${text}</p>
<div class="actions"><button class="button button-destructive">${buttonLabel}</button><a class="button button-secondary" href="${path}">${peopleWords.key.keep}</a></div></div></form></details>`;
}
