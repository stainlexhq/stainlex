import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { signUpFormParts } from '../constants/sign-up-form-parts.constant.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISubscriberChoice } from '../interfaces/i-subscriber-choice.js';
import { labelComponents } from './component-labels.function.js';
import { isHub } from './is-hub.function.js';
import { renderPageIcon } from './page-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderChoices } from './sign-up-choices.function.js';
import { listVisibleComponents } from './visible-components.function.js';

const words = pageWords.signUp;
const parts = signUpFormParts;

/** What the script can say of a sign-up that did not arrive, by the outcome it finds; `SignUpFailure` of the script. */
const failures = [
  ['refused', words.refusedTitle, words.refused],
  ['tooMany', words.tooManyTitle, words.tooMany],
  ['tooManyToday', words.tooManyTodayTitle, words.tooManyToday],
  ['unreachable', words.unreachableTitle, words.unreachable],
] as const;

/**
 * Draws the form by which a reader signs up for emails (F50, design part 2 §10.1, look guide §6).
 *
 * @remarks
 * It posts to the subscriber port, on a host of its own. Without a script the browser goes there, and the server sends it back
 * to the message `#check-mail`. With one the page stays, and it can also say that the server does not answer. The page is
 * public, so nothing in it says who signed up.
 */
export class SignUpFormService {
  /**
   * @param model - the public model.
   * @returns the form, for the body of the panel "Get updates"; `null` while there is no sign-up.
   */
  renderForm(model: ISiteModel): SafeHtml | null {
    const { subscriberUrl } = model.page;
    if (subscriberUrl === undefined) return null;
    return safeHtml`<form class="panel-body subscribe" method="post" action="${new URL(parts.path, subscriberUrl).href}" data-status-sign-up data-status-key="sign-up">
<p class="subscribe-sent small" id="${parts.sentAnchor}" tabindex="-1"><b>${words.sentTitle}</b> ${words.sent}</p>
${failures.map(renderFailure)}<div><label class="label" for="email">${words.address}</label>
<div class="subscribe-row"><input class="input" id="email" type="email" name="${parts.addressField}" autocomplete="email" maxlength="254" required><button class="button">${words.subscribe}</button></div></div>
${isHub(model) ? renderWholePage() : renderChoices(listChoices(model), true)}
<div class="subscribe-topic"><label class="label" for="topic">${words.trap}</label><input class="input" id="topic" name="${parts.trapField}" tabindex="-1" autocomplete="off"></div>
<p class="small muted">${isHub(model) ? linkedPageWords.signUpPromise : words.promise}</p>
<p class="subscribe-without-script small muted">${words.withoutScript}</p>
</form>
`;
  }
}

/** @returns a message that only the script shows. */
function renderFailure([outcome, title, text]: (typeof failures)[number]): SafeHtml {
  return safeHtml`<p class="subscribe-failed small" role="alert" data-status-sign-up-failure="${outcome}" hidden>${renderPageIcon('degraded')}<span><b>${title}</b> ${text}</span></p>
`;
}

/** @returns what a hub's form sends in place of a choice: there is nothing to choose, and the server asks for the scope. */
function renderWholePage(): SafeHtml {
  return safeHtml`<input type="hidden" name="${parts.scopeField}" value="${parts.wholePage}">`;
}

/** @returns the components a reader can choose, none of them chosen yet. */
function listChoices({ components, groups }: ISiteModel): ISubscriberChoice[] {
  const visible = listVisibleComponents(components);
  const labels = labelComponents(visible, groups);
  return visible.map(({ id }) => ({ id, label: labels.get(id) ?? '', isChosen: false }));
}
